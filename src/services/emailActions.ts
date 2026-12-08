import { useUIStore } from "@/stores/uiStore";
import { getMergedChildIds } from "./db/threadExtras";
import { useThreadStore } from "@/stores/threadStore";
import { batch } from "@/stores/createStore";
import {
  applyThreadChange,
  isThreadListed,
  runThreadChange,
  threadKey,
  type ThreadChange,
} from "@/services/threads/threadCollections";
import { invalidateCountsSoon } from "@/services/query/invalidation";
import { queryClient } from "@/services/query/queryClient";
import { getEmailProvider } from "@/services/email/providerFactory";
import { enqueuePendingOperation } from "@/services/db/pendingOperations";
import { classifyError } from "@/utils/networkErrors";
import { getDb } from "@/services/db/connection";
import { navigateToThread, getSelectedThreadId } from "@/router/navigate";
import { applyLabelChangeToStoredMessages, getMessageIdsForThreads } from "@/services/db/messages";
import { getGmailClient } from "@/services/gmail/tokenManager";
import { recordSignal, signalOfAction } from "@/services/signals";
import {
  deleteThreadsOnServer,
  groupForBatchModify,
  modifyGroupOnServer,
  type BulkGroup,
  type BulkUnit,
  type LabelChange,
} from "@/services/gmail/bulkModify";

// ---------------------------------------------------------------------------
// Action types
// ---------------------------------------------------------------------------

export type EmailAction =
  | { type: "archive"; threadId: string; messageIds: string[] }
  | { type: "trash"; threadId: string; messageIds: string[] }
  | { type: "permanentDelete"; threadId: string; messageIds: string[] }
  | {
      type: "markRead";
      threadId: string;
      messageIds: string[];
      read: boolean;
    }
  | {
      type: "star";
      threadId: string;
      messageIds: string[];
      starred: boolean;
    }
  | {
      type: "spam";
      threadId: string;
      messageIds: string[];
      isSpam: boolean;
    }
  | {
      type: "moveToFolder";
      threadId: string;
      messageIds: string[];
      folderPath: string;
    }
  | { type: "addLabel"; threadId: string; labelId: string }
  | { type: "removeLabel"; threadId: string; labelId: string }
  | {
      type: "sendMessage";
      rawBase64Url: string;
      threadId?: string;
    }
  | {
      type: "createDraft";
      rawBase64Url: string;
      threadId?: string;
    }
  | {
      type: "updateDraft";
      draftId: string;
      rawBase64Url: string;
      threadId?: string;
    }
  | { type: "deleteDraft"; draftId: string };

// ---------------------------------------------------------------------------
// Result type
// ---------------------------------------------------------------------------

export interface ActionResult {
  success: boolean;
  queued?: boolean;
  error?: string;
  data?: unknown;
}

// ---------------------------------------------------------------------------
// Optimistic list changes
// ---------------------------------------------------------------------------

function getNextThreadId(currentId: string): string | null {
  // Only auto-advance if the removed thread is the one being viewed
  const selectedId = getSelectedThreadId();
  if (selectedId !== currentId) return null;
  const { threads } = useThreadStore.getState();
  const idx = threads.findIndex((t) => t.id === currentId);
  if (idx === -1) return null;
  // Prefer next thread, fall back to previous
  const next = threads[idx + 1];
  if (next) return next.id;
  const prev = threads[idx - 1];
  if (prev) return prev.id;
  return null;
}

/** Actions that take the thread out of the list on screen. */
const REMOVES = new Set<EmailAction["type"]>(["archive", "trash", "permanentDelete", "spam", "moveToFolder"]);

/**
 * How an action changes the lists' rows while it runs. Rolled back by
 * runThreadChange if the action fails for good.
 */
function listChange(accountId: string, action: EmailAction): ThreadChange | null {
  if (!("threadId" in action) || !action.threadId) return null;
  const keys = [threadKey(accountId, action.threadId)];
  if (REMOVES.has(action.type)) return { keys, remove: true };
  switch (action.type) {
    case "markRead": {
      const read = action.read;
      return { keys, update: (d) => { d.isRead = read; } };
    }
    case "star": {
      const starred = action.starred;
      return { keys, update: (d) => { d.isStarred = starred; } };
    }
    default:
      // Labels, sends and drafts have no universal list change.
      return null;
  }
}

/**
 * The inverse of a read-state or star change. Bulk actions show the new state
 * up front, so a failure later has no optimistic change to roll back.
 */
function inverseChange(change: ThreadChange, action: EmailAction): ThreadChange | undefined {
  if (action.type === "markRead") return { keys: change.keys, update: (d) => { d.isRead = !action.read; } };
  if (action.type === "star") return { keys: change.keys, update: (d) => { d.isStarred = !action.starred; } };
  return undefined;
}

// ---------------------------------------------------------------------------
// Local DB updates (so offline reads reflect changes)
// ---------------------------------------------------------------------------

async function applyLocalDbUpdate(
  accountId: string,
  action: EmailAction,
): Promise<void> {
  const db = await getDb();
  switch (action.type) {
    case "markRead":
      await db.execute(
        "UPDATE threads SET is_read = $1 WHERE account_id = $2 AND id = $3",
        [action.read ? 1 : 0, accountId, action.threadId],
      );
      break;
    case "star":
      await db.execute(
        "UPDATE threads SET is_starred = $1 WHERE account_id = $2 AND id = $3",
        [action.starred ? 1 : 0, accountId, action.threadId],
      );
      if (action.starred) {
        await db.execute(
          "INSERT OR IGNORE INTO thread_labels (account_id, thread_id, label_id) VALUES ($1, $2, 'STARRED')",
          [accountId, action.threadId],
        );
      } else {
        await db.execute(
          "DELETE FROM thread_labels WHERE account_id = $1 AND thread_id = $2 AND label_id = 'STARRED'",
          [accountId, action.threadId],
        );
      }
      break;
    case "archive":
      await db.execute(
        "DELETE FROM thread_labels WHERE account_id = $1 AND thread_id = $2 AND label_id = 'INBOX'",
        [accountId, action.threadId],
      );
      break;
    case "trash":
      await db.execute(
        "DELETE FROM thread_labels WHERE account_id = $1 AND thread_id = $2 AND label_id = 'INBOX'",
        [accountId, action.threadId],
      );
      await db.execute(
        "INSERT OR IGNORE INTO thread_labels (account_id, thread_id, label_id) VALUES ($1, $2, 'TRASH')",
        [accountId, action.threadId],
      );
      break;
    case "permanentDelete":
      await db.execute(
        "DELETE FROM threads WHERE account_id = $1 AND id = $2",
        [accountId, action.threadId],
      );
      break;
    case "spam":
      if (action.isSpam) {
        await db.execute(
          "DELETE FROM thread_labels WHERE account_id = $1 AND thread_id = $2 AND label_id = 'INBOX'",
          [accountId, action.threadId],
        );
        await db.execute(
          "INSERT OR IGNORE INTO thread_labels (account_id, thread_id, label_id) VALUES ($1, $2, 'SPAM')",
          [accountId, action.threadId],
        );
      } else {
        await db.execute(
          "DELETE FROM thread_labels WHERE account_id = $1 AND thread_id = $2 AND label_id = 'SPAM'",
          [accountId, action.threadId],
        );
        await db.execute(
          "INSERT OR IGNORE INTO thread_labels (account_id, thread_id, label_id) VALUES ($1, $2, 'INBOX')",
          [accountId, action.threadId],
        );
      }
      break;
    case "addLabel":
      await db.execute(
        "INSERT OR IGNORE INTO thread_labels (account_id, thread_id, label_id) VALUES ($1, $2, $3)",
        [accountId, action.threadId, action.labelId],
      );
      break;
    case "removeLabel":
      await db.execute(
        "DELETE FROM thread_labels WHERE account_id = $1 AND thread_id = $2 AND label_id = $3",
        [accountId, action.threadId, action.labelId],
      );
      break;
    default:
      break;
  }
  const change = labelChangeOf(action);
  if (change && "threadId" in action && action.threadId) {
    await applyLabelChangeToStoredMessages(accountId, [action.threadId], change);
  }
}

/** The same local DB changes as applyLocalDbUpdate, for many threads at once. */
async function applyLocalDbUpdateMany(
  accountId: string,
  action: EmailAction,
  threadIds: string[],
): Promise<void> {
  const db = await getDb();
  for (let i = 0; i < threadIds.length; i += 400) {
    const chunk = threadIds.slice(i, i + 400);
    const inList = chunk.map((_, idx) => `$${idx + 2}`).join(", ");
    const params = [accountId, ...chunk];
    const n = chunk.length + 2;
    const setFlag = (column: "is_read" | "is_starred", on: boolean) =>
      db.execute(`UPDATE threads SET ${column} = ${on ? 1 : 0} WHERE account_id = $1 AND id IN (${inList})`, params);
    const removeLabel = (labelId: string) =>
      db.execute(
        `DELETE FROM thread_labels WHERE account_id = $1 AND thread_id IN (${inList}) AND label_id = $${n}`,
        [...params, labelId],
      );
    const addLabel = (labelId: string) =>
      db.execute(
        `INSERT OR IGNORE INTO thread_labels (account_id, thread_id, label_id)
         SELECT account_id, id, $${n} FROM threads WHERE account_id = $1 AND id IN (${inList})`,
        [...params, labelId],
      );
    switch (action.type) {
      case "markRead":
        await setFlag("is_read", action.read);
        break;
      case "star":
        await setFlag("is_starred", action.starred);
        await (action.starred ? addLabel("STARRED") : removeLabel("STARRED"));
        break;
      case "archive":
        await removeLabel("INBOX");
        break;
      case "trash":
        await removeLabel("INBOX");
        await addLabel("TRASH");
        break;
      case "spam":
        await removeLabel(action.isSpam ? "INBOX" : "SPAM");
        await addLabel(action.isSpam ? "SPAM" : "INBOX");
        break;
      case "addLabel":
        await addLabel(action.labelId);
        break;
      case "removeLabel":
        await removeLabel(action.labelId);
        break;
      case "permanentDelete":
        await db.execute(`DELETE FROM threads WHERE account_id = $1 AND id IN (${inList})`, params);
        break;
      default:
        for (const id of chunk) await applyLocalDbUpdate(accountId, { ...action, threadId: id } as EmailAction);
        continue;
    }
    const change = labelChangeOf(action);
    if (change) await applyLabelChangeToStoredMessages(accountId, chunk, change);
  }
}

/** The Gmail label change an action makes (as GmailApiProvider does it), or null when it is not one. */
export function labelChangeOf(action: EmailAction): LabelChange | null {
  switch (action.type) {
    case "archive":
      return { add: [], remove: ["INBOX"] };
    case "trash":
      return { add: ["TRASH"], remove: ["INBOX"] };
    case "markRead":
      return action.read ? { add: [], remove: ["UNREAD"] } : { add: ["UNREAD"], remove: [] };
    case "star":
      return action.starred ? { add: ["STARRED"], remove: [] } : { add: [], remove: ["STARRED"] };
    case "spam":
      return action.isSpam ? { add: ["SPAM"], remove: ["INBOX"] } : { add: ["INBOX"], remove: ["SPAM"] };
    case "addLabel":
      return { add: [action.labelId], remove: [] };
    case "removeLabel":
      return { add: [], remove: [action.labelId] };
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Core execution
// ---------------------------------------------------------------------------

function getResourceId(action: EmailAction): string {
  if ("threadId" in action && action.threadId) return action.threadId;
  if ("draftId" in action) return action.draftId;
  return crypto.randomUUID();
}

function actionToParams(action: EmailAction): Record<string, unknown> {
  // Strip the type field — it's stored separately as operation_type
  const { type: _, ...rest } = action;
  return rest;
}

async function executeViaProvider(
  accountId: string,
  action: EmailAction,
): Promise<unknown> {
  const provider = await getEmailProvider(accountId);
  switch (action.type) {
    case "archive":
      return provider.archive(action.threadId, action.messageIds);
    case "trash":
      return provider.trash(action.threadId, action.messageIds);
    case "permanentDelete":
      return provider.permanentDelete(action.threadId, action.messageIds);
    case "markRead":
      return provider.markRead(
        action.threadId,
        action.messageIds,
        action.read,
      );
    case "star":
      return provider.star(
        action.threadId,
        action.messageIds,
        action.starred,
      );
    case "spam":
      return provider.spam(
        action.threadId,
        action.messageIds,
        action.isSpam,
      );
    case "moveToFolder":
      return provider.moveToFolder(
        action.threadId,
        action.messageIds,
        action.folderPath,
      );
    case "addLabel":
      return provider.addLabel(action.threadId, action.labelId);
    case "removeLabel":
      return provider.removeLabel(action.threadId, action.labelId);
    case "sendMessage":
      return provider.sendMessage(action.rawBase64Url, action.threadId);
    case "createDraft":
      return provider.createDraft(action.rawBase64Url, action.threadId);
    case "updateDraft":
      return provider.updateDraft(
        action.draftId,
        action.rawBase64Url,
        action.threadId,
      );
    case "deleteDraft":
      return provider.deleteDraft(action.draftId);
  }
}

const MERGE_FOLLOWS = new Set<EmailAction["type"]>(["archive", "trash", "permanentDelete", "markRead", "spam", "moveToFolder"]);

export async function executeEmailAction(
  accountId: string,
  action: EmailAction,
  followMerges = true,
): Promise<ActionResult> {
  // Top-level calls only: a merged child follows its parent, it was not chosen. Recorded
  // before anything else so the row still shows the thread as the user saw it.
  if (followMerges) {
    const signal = signalOfAction(action);
    if (signal) recordSignal(signal.kind, accountId, "threadId" in action ? action.threadId : null, signal.value);
  }
  // Threads merged into this one follow it: archive, trash, read state and so on.
  // One level only, so a bad merge record can never loop. They run before the
  // thread's own action, while its row already shows the change.
  const followChildren = async () => {
    if (!followMerges || !MERGE_FOLLOWS.has(action.type) || !("threadId" in action) || !action.threadId) return;
    const children = await getMergedChildIds(accountId, action.threadId).catch(() => []);
    for (const child of children) {
      if (child === action.threadId) continue;
      await executeEmailAction(accountId, { ...action, threadId: child, messageIds: [] } as EmailAction, false);
    }
  };
  const persist = async () => {
    await followChildren();
    return persistEmailAction(accountId, action);
  };

  const change = listChange(accountId, action);
  if (!change || !("threadId" in action) || !action.threadId) return persist();

  const threadId = action.threadId;
  const listed = change.keys.some(isThreadListed);
  let pending!: Promise<ActionResult>;
  // Leaving the viewed thread moves on to its neighbour, in the same store update as the removal.
  batch(() => {
    const nextId = change.remove ? getNextThreadId(threadId) : null;
    if (change.remove) {
      const store = useThreadStore.getState();
      // A listed row leaves through its collection (below), so a failure can bring it back.
      if (listed) store.deselectThreads([threadId]);
      else store.removeThread(threadId);
    }
    pending = runThreadChange(change, persist, {
      isFailure: (r) => !r.success,
      revert: inverseChange(change, action),
    });
    if (nextId) navigateToThread(nextId);
  });
  const result = await pending;
  if (result.success) invalidateCountsSoon(queryClient);
  return result;
}

/**
 * Everything after the optimistic change: local DB, then the provider, or the
 * offline queue when offline or on a retryable error. Resolves with
 * `success: false` only when the action failed for good.
 */
async function persistEmailAction(accountId: string, action: EmailAction): Promise<ActionResult> {
  // 1. Local DB update
  try {
    await applyLocalDbUpdate(accountId, action);
  } catch (err) {
    console.warn("Local DB update failed:", err);
  }

  // 2. If offline, queue
  if (!useUIStore.getState().isOnline) {
    await enqueuePendingOperation(
      accountId,
      action.type,
      getResourceId(action),
      actionToParams(action),
    );
    return { success: true, queued: true };
  }

  // 3. Try online execution
  try {
    const data = await executeViaProvider(accountId, action);
    return { success: true, data };
  } catch (err) {
    const classified = classifyError(err);

    if (classified.isRetryable) {
      // Queue for retry
      await enqueuePendingOperation(
        accountId,
        action.type,
        getResourceId(action),
        actionToParams(action),
      );
      return { success: true, queued: true };
    }

    // Permanent error: the caller rolls the list change back.
    console.error(`Email action ${action.type} failed permanently:`, err);
    return { success: false, error: classified.message };
  }
}

// ---------------------------------------------------------------------------
// Bulk label changes (Gmail API accounts)
// ---------------------------------------------------------------------------

/** A bulk action without its thread: the same change for every thread. */
export type BulkEmailAction =
  | { type: "archive" }
  | { type: "trash" }
  | { type: "markRead"; read: boolean }
  | { type: "star"; starred: boolean }
  | { type: "spam"; isSpam: boolean }
  | { type: "addLabel"; labelId: string }
  | { type: "removeLabel"; labelId: string }
  | { type: "permanentDelete" };

/** Groups of `size` units each, with no stored message ids (permanent delete needs none). */
function chunkUnits(units: BulkUnit[], size: number): BulkGroup[] {
  const out: BulkGroup[] = [];
  for (let i = 0; i < units.length; i += size) {
    const slice = units.slice(i, i + size);
    out.push({ units: slice, messageIds: [], unknownThreads: slice.flatMap((u) => u.members) });
  }
  return out;
}

const withThread = (action: BulkEmailAction, threadId: string): EmailAction =>
  ({ ...action, threadId, ...("labelId" in action ? {} : { messageIds: [] }) }) as EmailAction;

/** Threads merged into each parent, for actions that merged threads follow. */
async function mergedChildrenOf(accountId: string, parentIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const db = await getDb();
  for (let i = 0; i < parentIds.length; i += 400) {
    const chunk = parentIds.slice(i, i + 400);
    const rows = await db.select<{ thread_id: string; merged_into: string }[]>(
      `SELECT thread_id, merged_into FROM thread_extras
       WHERE account_id = $1 AND merged_into IN (${chunk.map((_, idx) => `$${idx + 2}`).join(", ")})`,
      [accountId, ...chunk],
    );
    for (const r of rows) {
      if (r.thread_id === r.merged_into) continue;
      const list = out.get(r.merged_into);
      if (list) list.push(r.thread_id);
      else out.set(r.merged_into, [r.thread_id]);
    }
  }
  return out;
}

/**
 * Apply one label-changing action to many threads of a Gmail API account in a
 * handful of calls (messages.batchModify, up to 1000 messages each; see
 * gmail/bulkModify). Permanent delete goes out as threads.delete, 50 per HTTP
 * batch request. Behaves like executeEmailAction for each thread: rows
 * change at once and come back if their thread fails for good, merged
 * threads follow their parent, the local DB is updated, and offline or
 * retryable failures go to the offline queue one operation per thread.
 * `onProgress` reports threads done after each call. Resolves with the ids
 * of threads that failed.
 */
export async function executeBulkGmailAction(
  accountId: string,
  threadIds: string[],
  action: BulkEmailAction,
  onProgress?: (done: number, total: number) => void,
): Promise<string[]> {
  const ids = [...new Set(threadIds)];
  if (ids.length === 0) return [];
  const template = withThread(action, ids[0]!);
  const signal = signalOfAction(template);
  if (signal) recordSignal(signal.kind, accountId, ids, { ...signal.value, bulk: ids.length });
  // Permanent delete has no label change: it goes out as threads.delete, 50 per HTTP batch.
  const change = labelChangeOf(template);
  const keyOf = (id: string) => threadKey(accountId, id);

  // Rows change at once (before anything is awaited), as executeEmailAction changes one.
  if (REMOVES.has(template.type)) {
    const removing = new Set(ids);
    batch(() => {
      const store = useThreadStore.getState();
      const selected = getSelectedThreadId();
      let nextId: string | null = null;
      if (selected && removing.has(selected)) {
        const at = store.threads.findIndex((t) => t.id === selected);
        if (at !== -1) {
          const after = store.threads.slice(at + 1).find((t) => !removing.has(t.id));
          const before = store.threads.slice(0, at).reverse().find((t) => !removing.has(t.id));
          nextId = (after ?? before)?.id ?? null;
        }
      }
      const listed = ids.filter((id) => isThreadListed(keyOf(id)));
      const unlisted = ids.filter((id) => !isThreadListed(keyOf(id)));
      if (listed.length > 0) store.deselectThreads(listed);
      if (unlisted.length > 0) store.removeThreads(unlisted);
      if (nextId) navigateToThread(nextId);
    });
  }

  let finish!: (failed: string[]) => void;
  const work = new Promise<string[]>((resolve) => (finish = resolve));
  const failedKeys: string[] = [];
  const rowChange = listChange(accountId, template);
  const rows = rowChange
    ? (() => {
        const inverse = inverseChange(rowChange, template);
        return runThreadChange({ ...rowChange, keys: ids.map(keyOf) }, () => work, {
          isFailure: (failed) => failed.length > 0,
          // Rows already showing the new state (set up front by the caller) go back only where their thread failed.
          revert: inverse ? { ...inverse, keys: failedKeys } : undefined,
        });
      })()
    : work;

  const failed: string[] = [];
  const settled = new Set<string>();
  try {
    const children = MERGE_FOLLOWS.has(template.type) ? await mergedChildrenOf(accountId, ids) : new Map<string, string[]>();
    const units: BulkUnit[] = ids.map((id) => ({ threadId: id, members: [id, ...(children.get(id) ?? [])] }));
    const groups = change
      ? groupForBatchModify(
          units,
          await getMessageIdsForThreads(
            accountId,
            units.flatMap((u) => u.members),
            // Only the messages this would actually change.
            change,
          ),
        )
      : chunkUnits(units, 50);

    const queue = async (threads: string[]) => {
      for (const id of threads) {
        const one = withThread(action, id);
        await enqueuePendingOperation(accountId, one.type, getResourceId(one), actionToParams(one));
      }
    };

    let done = 0;
    for (const group of groups) {
      const parents = group.units.map((u) => u.threadId);
      const members = group.units.flatMap((u) => u.members);
      try {
        await applyLocalDbUpdateMany(accountId, template, members);
      } catch (err) {
        console.warn("Local DB update failed:", err);
      }

      if (!useUIStore.getState().isOnline) {
        await queue(members);
      } else {
        let outcomes: Map<string, "ok" | "retry" | "failed">;
        try {
          const client = await getGmailClient(accountId);
          outcomes = change
            ? await modifyGroupOnServer(client, group, change)
            : await deleteThreadsOnServer(client, members);
        } catch (err) {
          // No client (e.g. tokens missing): nothing reached the server.
          console.error(`Bulk ${template.type} failed:`, err);
          const retry = classifyError(err).isRetryable ? "retry" : "failed";
          outcomes = new Map(members.map((id) => [id, retry]));
        }
        await queue(members.filter((id) => outcomes.get(id) === "retry"));
        failed.push(...parents.filter((id) => outcomes.get(id) === "failed"));
      }
      for (const id of parents) settled.add(id);
      done += parents.length;
      onProgress?.(done, ids.length);
    }
  } catch (err) {
    // Threads not reached yet fail; groups already sent keep their outcome.
    console.error(`Bulk ${template.type} failed:`, err);
    failed.push(...ids.filter((id) => !settled.has(id)));
  }

  failedKeys.push(...failed.map(keyOf));
  finish(failed);
  await rows.catch((err: unknown) => console.error(`Bulk ${template.type} failed:`, err));

  // A partly failed change rolled back as a whole: re-apply it to the threads that went through.
  if (rowChange && failed.length > 0 && failed.length < ids.length) {
    const failedSet = new Set(failed);
    applyThreadChange({ ...rowChange, keys: ids.filter((id) => !failedSet.has(id)).map(keyOf) });
  }
  if (failed.length < ids.length) invalidateCountsSoon(queryClient);
  return failed;
}

// ---------------------------------------------------------------------------
// Execute a queued operation (used by queue processor)
// ---------------------------------------------------------------------------

export async function executeQueuedAction(
  accountId: string,
  operationType: string,
  params: Record<string, unknown>,
): Promise<void> {
  const action = { type: operationType, ...params } as EmailAction;
  await executeViaProvider(accountId, action);
}

// ---------------------------------------------------------------------------
// Convenience wrappers
// ---------------------------------------------------------------------------

export function archiveThread(
  accountId: string,
  threadId: string,
  messageIds: string[],
): Promise<ActionResult> {
  return executeEmailAction(accountId, {
    type: "archive",
    threadId,
    messageIds,
  });
}

export function trashThread(
  accountId: string,
  threadId: string,
  messageIds: string[],
): Promise<ActionResult> {
  return executeEmailAction(accountId, {
    type: "trash",
    threadId,
    messageIds,
  });
}

export function permanentDeleteThread(
  accountId: string,
  threadId: string,
  messageIds: string[],
): Promise<ActionResult> {
  return executeEmailAction(accountId, {
    type: "permanentDelete",
    threadId,
    messageIds,
  });
}

export function markThreadRead(
  accountId: string,
  threadId: string,
  messageIds: string[],
  read: boolean,
): Promise<ActionResult> {
  return executeEmailAction(accountId, {
    type: "markRead",
    threadId,
    messageIds,
    read,
  });
}

export function starThread(
  accountId: string,
  threadId: string,
  messageIds: string[],
  starred: boolean,
): Promise<ActionResult> {
  return executeEmailAction(accountId, {
    type: "star",
    threadId,
    messageIds,
    starred,
  });
}

export function spamThread(
  accountId: string,
  threadId: string,
  messageIds: string[],
  isSpam: boolean,
): Promise<ActionResult> {
  return executeEmailAction(accountId, {
    type: "spam",
    threadId,
    messageIds,
    isSpam,
  });
}

export function moveThread(
  accountId: string,
  threadId: string,
  messageIds: string[],
  folderPath: string,
): Promise<ActionResult> {
  return executeEmailAction(accountId, {
    type: "moveToFolder",
    threadId,
    messageIds,
    folderPath,
  });
}

export function addThreadLabel(
  accountId: string,
  threadId: string,
  labelId: string,
): Promise<ActionResult> {
  return executeEmailAction(accountId, {
    type: "addLabel",
    threadId,
    labelId,
  });
}

export function removeThreadLabel(
  accountId: string,
  threadId: string,
  labelId: string,
): Promise<ActionResult> {
  return executeEmailAction(accountId, {
    type: "removeLabel",
    threadId,
    labelId,
  });
}

export async function sendEmail(
  accountId: string,
  rawBase64Url: string,
  threadId?: string,
): Promise<ActionResult> {
  const result = await executeEmailAction(accountId, {
    type: "sendMessage",
    rawBase64Url,
    threadId,
  });

  // Notify the UI to refresh (so sent message appears in Sent folder)
  if (result.success) {
    // Replying takes a thread off the Reply Later pile.
    if (threadId) {
      await import("./threadExtrasActions").then((m) => m.clearReplyLater(accountId, threadId)).catch(() => {});
    }
    window.dispatchEvent(new Event("velo-sync-done"));
  }

  return result;
}

export function createDraft(
  accountId: string,
  rawBase64Url: string,
  threadId?: string,
): Promise<ActionResult> {
  return executeEmailAction(accountId, {
    type: "createDraft",
    rawBase64Url,
    threadId,
  });
}

export function updateDraft(
  accountId: string,
  draftId: string,
  rawBase64Url: string,
  threadId?: string,
): Promise<ActionResult> {
  return executeEmailAction(accountId, {
    type: "updateDraft",
    draftId,
    rawBase64Url,
    threadId,
  });
}

export function deleteDraft(
  accountId: string,
  draftId: string,
): Promise<ActionResult> {
  return executeEmailAction(accountId, { type: "deleteDraft", draftId });
}
