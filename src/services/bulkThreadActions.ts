import type { Thread } from "@/stores/threadStore";
import { useThreadStore } from "@/stores/threadStore";
import { archiveThread, trashThread, markThreadRead } from "./emailActions";
import { getMessagesForThread } from "./db/messages";

export type BulkAction = "archive" | "trash" | "markRead";

const CONCURRENCY = 4;

/**
 * Apply one action to many threads. Each thread goes through emailActions
 * with its own account, so it works offline and across accounts.
 * Returns how many threads failed.
 */
export async function runBulkThreadAction(
  threads: Thread[],
  action: BulkAction,
  removeFromList: boolean,
): Promise<number> {
  // One store update up front instead of one re-render per thread.
  if (removeFromList) useThreadStore.getState().removeThreads(threads.map((t) => t.id));

  let failed = 0;
  let next = 0;
  const worker = async () => {
    while (next < threads.length) {
      const t = threads[next++]!;
      try {
        const result =
          action === "archive"
            ? await archiveThread(t.accountId, t.id, [])
            : action === "trash"
              ? await trashThread(t.accountId, t.id, [])
              : await markThreadRead(t.accountId, t.id, [], true);
        if (!result.success) failed++;
      } catch {
        failed++;
      }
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
