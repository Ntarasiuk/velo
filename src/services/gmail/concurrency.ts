/**
 * Gmail answers 429 "Too many concurrent requests for user" when too many of an
 * account's calls run at once, and the calls inside one HTTP batch all run at
 * once. Each account gets a window of calls allowed in flight: it halves when
 * Gmail answers 429 and grows back by one with every batch that gets none.
 */
export const MAX_CONCURRENT_CALLS = 20;
export const MIN_CONCURRENT_CALLS = 5;

interface CallWindow {
  limit: number;
  inFlight: number;
  waiters: (() => void)[];
}

const windows = new Map<string, CallWindow>();

function windowFor(accountId: string): CallWindow {
  let w = windows.get(accountId);
  if (!w) {
    w = { limit: MAX_CONCURRENT_CALLS, inFlight: 0, waiters: [] };
    windows.set(accountId, w);
  }
  return w;
}

/** Calls the account may have in flight right now. */
export function concurrentCallLimit(accountId: string): number {
  return windowFor(accountId).limit;
}

/**
 * Wait until `count` more calls fit in the account's window and take them.
 * Resolves with the function that gives them back. A request larger than the
 * window runs alone.
 */
export async function acquireConcurrentCalls(accountId: string, count: number): Promise<() => void> {
  const w = windowFor(accountId);
  while (w.inFlight > 0 && w.inFlight + count > w.limit) {
    await new Promise<void>((resolve) => w.waiters.push(resolve));
  }
  w.inFlight += count;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    w.inFlight -= count;
    for (const wake of w.waiters.splice(0)) wake();
  };
}

/** Gmail said too many calls were in flight: halve the window. */
export function reportConcurrencyLimited(accountId: string): void {
  const w = windowFor(accountId);
  w.limit = Math.max(MIN_CONCURRENT_CALLS, Math.floor(w.limit / 2));
}

/** A batch went through without a 429: widen the window by one. */
export function reportCallsOk(accountId: string): void {
  const w = windowFor(accountId);
  w.limit = Math.min(MAX_CONCURRENT_CALLS, w.limit + 1);
}

/** Tests only. */
export function resetConcurrencyWindows(): void {
  windows.clear();
}
