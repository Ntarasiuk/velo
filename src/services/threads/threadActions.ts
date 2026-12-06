import type { Thread } from "@/stores/threadStore";
import { recordSignal, type SignalValue } from "@/services/signals";
import { useThreadStore } from "@/stores/threadStore";
import { archiveThread, addThreadLabel, removeThreadLabel, type ActionResult } from "@/services/emailActions";
import { muteThread, pinThread, unmuteThread, unpinThread } from "@/services/db/threads";
import { snoozeThread } from "@/services/snooze/snoozeManager";
import { invalidateCountsSoon } from "@/services/query/invalidation";
import { queryClient } from "@/services/query/queryClient";
import { isThreadListed, listOrderOf, runThreadChange, threadKey } from "./threadCollections";

/**
 * Thread actions outside emailActions (local flags and snooze), as optimistic
 * changes to the lists: rows change at once, the save runs as the change's
 * mutationFn, and a failed save puts the rows back.
 */

type ThreadRef = Pick<Thread, "id" | "accountId">;

const keysOf = (threads: ThreadRef[]) => threads.map((t) => threadKey(t.accountId, t.id));

/** Runs saves one after another while every row has already changed. */
function sequence() {
  let chain: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn);
    chain = next.catch(() => undefined);
    return next;
  };
}

/** Pin or unpin. A pinned row moves to the top of its list at once. */
export async function setThreadsPinned(threads: ThreadRef[], pinned: boolean): Promise<void> {
  recordByAccount(pinned ? "pin" : "unpin", threads);
  const queued = sequence();
  await Promise.all(
    threads.map((t) =>
      runThreadChange(
        {
          keys: keysOf([t]),
          update: (d) => {
            d.isPinned = pinned;
            d.listOrder = listOrderOf(d.rank, pinned);
          },
        },
        () => queued(() => (pinned ? pinThread : unpinThread)(t.accountId, t.id)),
      ).catch((err) => console.error("Failed to toggle pin:", err)),
    ),
  );
}

/** Muting archives the thread too, so later replies stay out of the inbox. */
export async function setThreadMuted(thread: ThreadRef, muted: boolean): Promise<void> {
  recordSignal(muted ? "mute" : "unmute", thread.accountId, thread.id);
  try {
    await runThreadChange(
      { keys: keysOf([thread]), update: (d) => { d.isMuted = muted; } },
      () => (muted ? muteThread : unmuteThread)(thread.accountId, thread.id),
    );
  } catch (err) {
    console.error(muted ? "Failed to mute:" : "Failed to unmute:", err);
    return;
  }
  if (muted) await archiveThread(thread.accountId, thread.id, []);
}

/** Snooze until `until` (as SnoozeDialog gives it): the rows leave the list now; each comes back if its save fails. */
export async function snoozeThreads(threads: ThreadRef[], until: number): Promise<void> {
  recordByAccount("snooze", threads, { until });
  const queued = sequence();
  const store = useThreadStore.getState();
  store.deselectThreads(threads.map((t) => t.id));
  // Threads no list holds (a thread window) only leave the store, as before.
  const unlisted = threads.filter((t) => !isThreadListed(threadKey(t.accountId, t.id)));
  if (unlisted.length > 0) store.removeThreads(unlisted.map((t) => t.id));
  await Promise.all(
    threads.map((t) =>
      runThreadChange({ keys: keysOf([t]), remove: true }, () => queued(() => snoozeThread(t.accountId, t.id, until)))
        .catch((err) => console.error("Failed to snooze:", err)),
    ),
  );
  invalidateCountsSoon(queryClient);
}

/** Add or remove a label; the row's labels change at once and come back if the provider refuses. */
export function setThreadLabel(thread: Pick<Thread, "id" | "accountId" | "labelIds">, labelId: string, on: boolean): Promise<ActionResult> {
  return runThreadChange(
    {
      keys: keysOf([thread]),
      update: (d) => {
        const has = d.labelIds.includes(labelId);
        if (on && !has) d.labelIds = [...d.labelIds, labelId];
        else if (!on && has) d.labelIds = d.labelIds.filter((l) => l !== labelId);
      },
    },
    () => (on ? addThreadLabel : removeThreadLabel)(thread.accountId, thread.id, labelId),
    { isFailure: (r) => !r.success },
  );
}

function recordByAccount(kind: string, threads: ThreadRef[], value?: SignalValue): void {
  const byAccount = new Map<string, string[]>();
  for (const t of threads) byAccount.set(t.accountId, [...(byAccount.get(t.accountId) ?? []), t.id]);
  for (const [accountId, ids] of byAccount) recordSignal(kind, accountId, ids, value);
}
