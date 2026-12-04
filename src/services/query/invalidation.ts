import type { QueryClient } from "@tanstack/react-query";
import { Debouncer } from "@tanstack/pacer";
import { SYNC_DONE_EVENT } from "@/hooks/useSyncDone";
import { isPileListKey, queryKeys } from "./keys";

/** Fired when piles, stages, notes or screener state change. Same string as threadExtrasActions.EXTRAS_CHANGED. */
const EXTRAS_CHANGED = "velo-extras-changed";

/**
 * After a sync (or a bulk change that announces itself the same way) mail can
 * have changed anywhere: every list, row extra, count and HEY page is stale.
 * Only queries on screen refetch; the rest refetch when shown again.
 */
export function invalidateAfterSync(client: QueryClient): Promise<void> {
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.threads.all }),
    client.invalidateQueries({ queryKey: queryKeys.counts.all }),
    client.invalidateQueries({ queryKey: queryKeys.bundles.all }),
    client.invalidateQueries({ queryKey: queryKeys.hey.all }),
  ]).then(() => undefined);
}

/**
 * Local extras changed (pile, stage, note, screener decision, sender bundle).
 * Rows already show the change optimistically, so only what is built from
 * extras reloads: the piles, their badges, bundles and the HEY pages.
 */
export function invalidateAfterExtrasChange(client: QueryClient): Promise<void> {
  return Promise.all([
    client.invalidateQueries({ predicate: (q) => isPileListKey(q.queryKey) }),
    client.invalidateQueries({ queryKey: queryKeys.counts.hey() }),
    client.invalidateQueries({ queryKey: queryKeys.bundles.senders() }),
    client.invalidateQueries({ queryKey: queryKeys.hey.all }),
  ]).then(() => undefined);
}

/** Badges after a thread action: read state and removals change unread counts. */
export function invalidateCounts(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: queryKeys.counts.all });
}

const countDebouncers = new WeakMap<QueryClient, Debouncer<() => unknown>>();

/** Coalesces the count refresh after a burst of actions (bulk read, select-all archive). */
export function invalidateCountsSoon(client: QueryClient, wait = 1000): void {
  let debouncer = countDebouncers.get(client);
  if (!debouncer) {
    debouncer = new Debouncer<() => unknown>(() => invalidateCounts(client), { wait });
    countDebouncers.set(client, debouncer);
  }
  debouncer.maybeExecute();
}

/**
 * Wire the app's change events to the query cache. Sync completions come in
 * bursts (one per account, plus rules and bundles), so they settle for
 * `syncWait` ms first, as the old per-component reloads did.
 */
export function installQueryInvalidation(client: QueryClient, syncWait = 500): () => void {
  const sync = new Debouncer(() => void invalidateAfterSync(client), { wait: syncWait });
  const onSync = () => sync.maybeExecute();
  const onExtras = () => void invalidateAfterExtrasChange(client);
  window.addEventListener(SYNC_DONE_EVENT, onSync);
  window.addEventListener(EXTRAS_CHANGED, onExtras);
  return () => {
    sync.cancel();
    window.removeEventListener(SYNC_DONE_EVENT, onSync);
    window.removeEventListener(EXTRAS_CHANGED, onExtras);
  };
}
