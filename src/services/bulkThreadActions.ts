import type { Thread } from "@/stores/threadStore";
import { useThreadStore } from "@/stores/threadStore";
import { archiveThread, trashThread, markThreadRead, spamThread, permanentDeleteThread } from "./emailActions";
import { deleteThread as deleteThreadFromDb } from "./db/threads";
import { getMessagesForThread } from "./db/messages";

export type BulkAction = "archive" | "trash" | "markRead" | "markUnread" | "spam" | "notSpam" | "deleteForever";

const CONCURRENCY = 4;

async function runOne(t: Thread, action: BulkAction): Promise<boolean> {
  switch (action) {
    case "archive":
      return (await archiveThread(t.accountId, t.id, [])).success;
    case "trash":
      return (await trashThread(t.accountId, t.id, [])).success;
    case "markRead":
      return (await markThreadRead(t.accountId, t.id, [], true)).success;
    case "markUnread":
      return (await markThreadRead(t.accountId, t.id, [], false)).success;
    case "spam":
      return (await spamThread(t.accountId, t.id, [], true)).success;
    case "notSpam":
      return (await spamThread(t.accountId, t.id, [], false)).success;
    case "deleteForever": {
      const result = await permanentDeleteThread(t.accountId, t.id, []);
      if (result.success) await deleteThreadFromDb(t.accountId, t.id);
      return result.success;
    }
  }
}

/**
 * Apply one action to many threads. Each thread goes through emailActions
 * with its own account, so it works offline and across accounts.
 * Returns how many threads failed.
 */
export async function runBulkThreadAction(
  threads: Thread[],
  action: BulkAction,
  removeFromList: boolean,
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  // One store update up front instead of one re-render per thread.
  if (removeFromList) useThreadStore.getState().removeThreads(threads.map((t) => t.id));

  let failed = 0;
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < threads.length) {
      const t = threads[next++]!;
      try {
        if (!(await runOne(t, action))) failed++;
      } catch {
        failed++;
      }
      onProgress?.(++done, threads.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, threads.length) }, worker));
  return failed;
}

/**
 * Unsubscribe from a sender using the newest thread that carries a
 * List-Unsubscribe header. Returns false when none of them has one.
 */
export async function unsubscribeFromSender(threads: Thread[]): Promise<boolean> {
  for (const t of threads.slice(0, 5)) {
    const messages = await getMessagesForThread(t.accountId, t.id);
    const msg = messages.find((m) => m.list_unsubscribe);
    if (!msg?.list_unsubscribe) continue;
    const { executeUnsubscribe } = await import("./unsubscribe/unsubscribeManager");
    const result = await executeUnsubscribe(
      t.accountId,
      t.id,
      msg.from_address ?? t.fromAddress ?? "",
      msg.from_name ?? t.fromName,
      msg.list_unsubscribe,
      msg.list_unsubscribe_post,
    );
    return result.success;
  }
  return false;
}
