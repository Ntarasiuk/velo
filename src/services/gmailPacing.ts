import { AsyncQueuer, RateLimiter } from "@tanstack/pacer";
import { classifyError } from "@/utils/networkErrors";
import { enqueueAll } from "@/utils/pacer";

/**
 * Pacing for mail API calls made in bulk.
 *
 * Each account gets its own lane: at most 5 per-thread calls in flight and 20
 * calls started per second. Lanes are shared, so two bulk actions on one
 * account share its budget while other accounts run in parallel. Calls that
 * fail with a rate limit are retried with exponential backoff.
 *
 * Batched work (HTTP batch requests, messages.batchModify) spends the same
 * per-second budget through `acquireCallSlots`: every call inside an HTTP
 * batch counts as one call, since Google counts it that way against quota.
 */
export const LANE_CONCURRENCY = 5;
export const LANE_REQUESTS_PER_SECOND = 20;
export const RATE_LIMIT_RETRY = {
  maxAttempts: 4,
  backoff: "exponential",
  baseWait: 1_000,
  maxWait: 16_000,
  jitter: 0.25,
} as const;

interface LaneJob {
  run: () => Promise<boolean>;
  settle: (ok: boolean) => void;
}

interface Lane {
  queuer: AsyncQueuer<LaneJob>;
  limiter: RateLimiter<() => void>;
}

const lanes = new Map<string, Lane>();

/** Gmail answers quota exhaustion with 429, or 403 with a rateLimitExceeded reason. */
export function isRateLimitError(err: unknown): boolean {
  if (classifyError(err).type === "quota") return true;
  const message = err instanceof Error ? err.message : String(err ?? "");
  return /ratelimitexceeded|resource_exhausted/i.test(message);
}

/** Wait for a slot in the account's per-second budget. */
async function takeSlot(limiter: RateLimiter<() => void>): Promise<void> {
  while (!limiter.maybeExecute()) {
    await new Promise((r) => setTimeout(r, Math.max(1, limiter.getMsUntilNextWindow())));
  }
}

function getLane(accountId: string): Lane {
  let lane = lanes.get(accountId);
  if (lane) return lane;
  const limiter = new RateLimiter(() => {}, {
    limit: LANE_REQUESTS_PER_SECOND,
    window: 1_000,
    windowType: "sliding",
  });
  const queuer = new AsyncQueuer<LaneJob>(
    async (job) => {
      await takeSlot(limiter);
      return job.run();
    },
    {
      concurrency: LANE_CONCURRENCY,
      asyncRetryerOptions: RATE_LIMIT_RETRY,
      onSuccess: (ok, job) => job.settle(ok === true),
      onError: (_err, job) => job.settle(false),
    },
  );
  lane = { queuer, limiter };
  lanes.set(accountId, lane);
  return lane;
}

/**
 * Wait until `count` calls fit in the account's per-second budget and spend
 * them. Shared with the lanes above, so batches and per-thread calls on one
 * account never add up to more than LANE_REQUESTS_PER_SECOND.
 */
export async function acquireCallSlots(accountId: string, count: number): Promise<void> {
  const { limiter } = getLane(accountId);
  for (let i = 0; i < count; i++) await takeSlot(limiter);
}

/**
 * Run `run` for every item, paced per `item.accountId`. `run` resolves true on
 * success and false on failure; a thrown rate-limit error is retried, any
 * other thrown error counts as a failure. Resolves with the failure count.
 */
export function runPacedPerAccount<T extends { accountId: string }>(
  items: readonly T[],
  run: (item: T) => Promise<boolean>,
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const total = items.length;
  if (total === 0) return Promise.resolve(0);

  return new Promise((resolve) => {
    let done = 0;
    let failed = 0;
    const settle = (ok: boolean) => {
      if (!ok) failed++;
      done++;
      onProgress?.(done, total);
      if (done === total) resolve(failed);
    };

    const byAccount = new Map<string, LaneJob[]>();
    for (const item of items) {
      const job: LaneJob = {
        run: async () => {
          try {
            return await run(item);
          } catch (err) {
            if (isRateLimitError(err)) throw err; // let the lane back off and retry
            return false;
          }
        },
        settle,
      };
      const jobs = byAccount.get(item.accountId);
      if (jobs) jobs.push(job);
      else byAccount.set(item.accountId, [job]);
    }
    for (const [accountId, jobs] of byAccount) enqueueAll(getLane(accountId).queuer, jobs);
  });
}

/** Tests only: drop all lanes and their rate budgets. */
export function resetPacingLanes(): void {
  for (const { queuer, limiter } of lanes.values()) {
    queuer.stop();
    queuer.clear();
    limiter.reset();
  }
  lanes.clear();
}
