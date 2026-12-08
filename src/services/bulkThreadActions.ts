import type { Thread } from "@/stores/threadStore";
import { useThreadStore } from "@/stores/threadStore";
import {
  archiveThread,
  trashThread,
  markThreadRead,
  spamThread,
  permanentDeleteThread,
  starThread,
  addThreadLabel,
  removeThreadLabel,
  executeBulkGmailAction,
  type BulkEmailAction,
} from "./emailActions";
import { deleteThread as deleteThreadFromDb } from "./db/threads";
import { getMessagesForThread } from "./db/messages";
import { getAccount } from "./db/accounts";
import { runPacedPerAccount } from "./gmailPacing";
import { applyThreadChange, threadKey } from "./threads/threadCollections";

export type BulkAction =
  | "archive"
  | "trash"
  | "markRead"
  | "markUnread"
  | "spam"
  | "notSpam"
  | "deleteForever"
  | "star"
  | "unstar"
  | "addLabel"
  | "removeLabel";

/** The batched form of a bulk action on a Gmail API account. */
function asBulkEmailAction(action: BulkAction, labelId: string): BulkEmailAction {
  switch (action) {
    case "archive":
      return { type: "archive" };
    case "trash":
      return { type: "trash" };
    case "markRead":
    case "markUnread":
      return { type: "markRead", read: action === "markRead" };
    case "spam":
    case "notSpam":
      return { type: "spam", isSpam: action === "spam" };
    case "star":
    case "unstar":
      return { type: "star", starred: action === "star" };
    case "addLabel":
      return { type: "addLabel", labelId };
    case "removeLabel":
      return { type: "removeLabel", labelId };
    case "deleteForever":
      return { type: "permanentDelete" };
  }
}

/** Accounts among these that use the Gmail API (the rest are IMAP). */
async function gmailApiAccounts(accountIds: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const id of new Set(accountIds)) {
    const account = await getAccount(id).catch(() => null);
    if (account && account.provider !== "imap" && account.provider !== "caldav") out.add(id);
  }
  return out;
}

function alreadyDone(t: Thread, action: BulkAction): boolean {
  switch (action) {
    case "markRead":
      return t.isRead === true;
    case "markUnread":
      return t.isRead === false;
    case "star":
      return t.isStarred === true;
    case "unstar":
      return t.isStarred === false;
    default:
      return false;
  }
}

async function runOne(t: Thread, action: BulkAction, labelId: string): Promise<boolean> {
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
    case "star":
      return (await starThread(t.accountId, t.id, [], true)).success;
    case "unstar":
      return (await starThread(t.accountId, t.id, [], false)).success;
    case "addLabel":
      return (await addThreadLabel(t.accountId, t.id, labelId)).success;
    case "removeLabel":
      return (await removeThreadLabel(t.accountId, t.id, labelId)).success;
    case "deleteForever": {
      const result = await permanentDeleteThread(t.accountId, t.id, []);
      if (result.success) await deleteThreadFromDb(t.accountId, t.id);
      return result.success;
    }
  }
}

/**
 * Apply one action to many threads, across accounts. On Gmail API accounts
 * label changes go out as messages.batchModify calls of up to 1000 messages
 * and permanent deletes as batched threads.delete (executeBulkGmailAction);
 * IMAP accounts go thread by thread through emailActions, paced per account
 * (see gmailPacing). Both work offline and roll rows back on failure.
 * `options.labelId` is the label for addLabel / removeLabel.
 * Returns how many threads failed.
 */
export async function runBulkThreadAction(
  threads: Thread[],
  action: BulkAction,
  removeFromList: boolean,
  onProgress?: (done: number, total: number) => void,
  options: { labelId?: string } = {},
): Promise<number> {
  // Skip threads already in the target state, where the caller knows it (bare {id, accountId} refs pass through).
  threads = threads.filter((t) => !alreadyDone(t, action));
  // One list update up front instead of one per thread. Each thread's own action
  // then finds its row already changed, and puts it back only if it fails.
  if (removeFromList) useThreadStore.getState().removeThreads(threads.map((t) => t.id));
  else if (action === "markRead" || action === "markUnread") {
    const read = action === "markRead";
    applyThreadChange({ keys: threads.map((t) => threadKey(t.accountId, t.id)), update: (d) => { d.isRead = read; } });
  }

  const labelId = options.labelId ?? "";
  const bulk = asBulkEmailAction(action, labelId);
  const bulkAccounts = await gmailApiAccounts(threads.map((t) => t.accountId));
  const single = threads.filter((t) => !bulkAccounts.has(t.accountId));
  const byAccount = new Map<string, string[]>();
  for (const t of threads) {
    if (!bulkAccounts.has(t.accountId)) continue;
    const ids = byAccount.get(t.accountId);
    if (ids) ids.push(t.id);
    else byAccount.set(t.accountId, [t.id]);
  }

  // Progress over every thread, whichever way it goes.
  const total = threads.length;
  const doneBy = new Map<string, number>();
  const report = (key: string) => (done: number) => {
    doneBy.set(key, done);
    let sum = 0;
    for (const n of doneBy.values()) sum += n;
    onProgress?.(sum, total);
  };

  const failures = await Promise.all([
    runPacedPerAccount(single, (t) => runOne(t, action, labelId), report("\u0000single")),
    ...[...byAccount].map(([accountId, ids]) =>
      executeBulkGmailAction(accountId, ids, bulk, report(accountId)).then((failed) => failed.length),
    ),
  ]);
  return failures.reduce((a, b) => a + b, 0);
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
