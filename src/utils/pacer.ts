import { AsyncQueuer } from "@tanstack/pacer";

/**
 * Add items to an AsyncQueuer and start as many as its concurrency allows
 * right away. A plain addItem() while a task is running waits for that task
 * to finish before filling free slots, so a burst would start one at a time.
 */
export function enqueueAll<T>(queuer: AsyncQueuer<T>, items: readonly T[]): void {
  if (items.length === 0) return;
  queuer.stop();
  for (const item of items) queuer.addItem(item);
  queuer.start();
}

interface LimitedTask {
  run: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (err: unknown) => void;
}

/**
 * Run async functions with at most `concurrency` in flight; the rest wait in
 * order. Returns a wrapper that resolves or rejects with the function's result.
 */
export function createConcurrencyLimit(concurrency: number): <T>(fn: () => Promise<T>) => Promise<T> {
  const queuer = new AsyncQueuer<LimitedTask>(
    async (task) => {
      try {
        task.resolve(await task.run());
      } catch (err) {
        task.reject(err);
      }
    },
    { concurrency, throwOnError: false },
  );
  return <T>(fn: () => Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      enqueueAll(queuer, [{ run: fn, resolve: resolve as (value: unknown) => void, reject }]);
    });
}
