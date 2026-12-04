import {
  LANE_CONCURRENCY,
  LANE_REQUESTS_PER_SECOND,
  isRateLimitError,
  resetPacingLanes,
  runPacedPerAccount,
} from "./gmailPacing";

/** A task that stays in flight until `release` is called for it. */
function controlledRunner() {
  const inFlight = new Map<string, number>();
  const maxInFlight = new Map<string, number>();
  const starts: { accountId: string; at: number }[] = [];
  const run = vi.fn(async (item: { accountId: string; id: number }, ms = 50) => {
    starts.push({ accountId: item.accountId, at: Date.now() });
    const n = (inFlight.get(item.accountId) ?? 0) + 1;
    inFlight.set(item.accountId, n);
    maxInFlight.set(item.accountId, Math.max(maxInFlight.get(item.accountId) ?? 0, n));
    await new Promise((r) => setTimeout(r, ms));
    inFlight.set(item.accountId, (inFlight.get(item.accountId) ?? 1) - 1);
    return true;
  });
  return { run, starts, maxInFlight };
}

const items = (accountId: string, count: number) => Array.from({ length: count }, (_, id) => ({ accountId, id }));

describe("runPacedPerAccount", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetPacingLanes();
  });
  afterEach(() => {
    resetPacingLanes();
    vi.useRealTimers();
  });

  it("resolves 0 right away for no items", async () => {
    await expect(runPacedPerAccount([], async () => true)).resolves.toBe(0);
  });

  it("caps calls in flight per account and runs accounts in parallel", async () => {
    const { run, maxInFlight } = controlledRunner();
    const done = runPacedPerAccount([...items("a", 12), ...items("b", 12)], (i) => run(i));
    // Both accounts start a full lane immediately.
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(LANE_CONCURRENCY * 2);
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(done).resolves.toBe(0);
    expect(maxInFlight.get("a")).toBe(LANE_CONCURRENCY);
    expect(maxInFlight.get("b")).toBe(LANE_CONCURRENCY);
  });

  it("starts at most the per-second budget for one account, even across separate calls", async () => {
    const { run, starts } = controlledRunner();
    // Fast calls, so concurrency alone would allow far more than the budget.
    const fast = (i: { accountId: string; id: number }) => run(i, 1);
    const first = runPacedPerAccount(items("a", 30), fast);
    const second = runPacedPerAccount(items("a", 30), fast);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(first).resolves.toBe(0);
    await expect(second).resolves.toBe(0);
    expect(starts).toHaveLength(60);
    for (const { at } of starts) {
      const inWindow = starts.filter((s) => s.at > at - 1_000 && s.at <= at).length;
      expect(inWindow).toBeLessThanOrEqual(LANE_REQUESTS_PER_SECOND);
    }
    // 60 calls at 20/s need about three seconds.
    expect(starts.at(-1)!.at - starts[0]!.at).toBeGreaterThanOrEqual(2_000);
  });

  it("retries rate-limit errors with backoff and then succeeds", async () => {
    let calls = 0;
    const run = vi.fn(async () => {
      calls++;
      if (calls < 3) throw new Error('Gmail API error: 429 {"error":{"status":"RESOURCE_EXHAUSTED"}}');
      return true;
    });
    const done = runPacedPerAccount(items("a", 1), run);
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(done).resolves.toBe(0);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("gives up after the retry budget and counts the item as failed", async () => {
    const run = vi.fn(async () => {
      throw new Error("Gmail API error: 403 userRateLimitExceeded");
    });
    const progress = vi.fn();
    const done = runPacedPerAccount(items("a", 1), run, progress);
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(done).resolves.toBe(1);
    expect(run).toHaveBeenCalledTimes(4);
    expect(progress).toHaveBeenCalledWith(1, 1);
  });

  it("does not retry other errors", async () => {
    const run = vi.fn(async () => {
      throw new Error("Gmail API error: 404 Not Found");
    });
    const done = runPacedPerAccount(items("a", 2), run);
    await vi.advanceTimersByTimeAsync(0);
    await expect(done).resolves.toBe(2);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe("isRateLimitError", () => {
  it("recognises Gmail quota errors only", () => {
    expect(isRateLimitError(new Error("Gmail API error: 429 Too Many Requests"))).toBe(true);
    expect(isRateLimitError(new Error("Gmail API error: 403 rateLimitExceeded"))).toBe(true);
    expect(isRateLimitError(new Error("Gmail API error: 403 insufficientPermissions"))).toBe(false);
    expect(isRateLimitError(new Error("Gmail API error: 404 Not Found"))).toBe(false);
  });
});
