import type { GmailClient, GmailHistoryItem, GmailMessage, GmailThread } from "./client";
import type { BatchCall, BatchPart } from "./batch";
import { parseGmailMessage, type ParsedMessage } from "./messageParser";
import {
  clearMessageLabelIds,
  decodeLabelIds,
  deleteMessages,
  getMessageLabelStates,
  setMessageLabelIds,
  upsertMessage,
} from "../db/messages";
import { upsertAttachment } from "../db/attachments";
import { getExistingThreadIds, recomputeThreadFromMessages } from "../db/threads";

/**
 * Delta sync from Gmail's history records.
 *
 * Label changes and deletions are applied to the stored messages directly;
 * only messages that are new to this device are fetched (messages.get), and a
 * thread's row is then rebuilt from its stored messages. A thread falls back
 * to a fetch when the device cannot apply its changes on its own:
 *  - not stored at all → the whole thread (threads.get full), as before;
 *  - stored, but some message's labels are unknown (synced before labels were
 *    kept per message) or a change names a message it lacks → the thread's
 *    current labels (threads.get minimal), plus any messages it lacks.
 * All fetches go through Gmail's HTTP batch endpoint.
 */

/** What history says happened to one thread, in history order. */
export interface ThreadDelta {
  added: string[];
  deleted: Set<string>;
  labelOps: { messageId: string; add: string[]; remove: string[] }[];
}

export interface HistoryDelta {
  /** The mailbox's history id at the time of the last page. */
  historyId: string;
  threads: Map<string, ThreadDelta>;
  /** New messages that arrived unread in the inbox (for notifications and filters). */
  newInboxMessageIds: Set<string>;
}

const HISTORY_FIELDS =
  "history(messagesAdded(message(id,threadId,labelIds)),messagesDeleted(message(id,threadId))," +
  "labelsAdded(labelIds,message(id,threadId)),labelsRemoved(labelIds,message(id,threadId))),historyId,nextPageToken";
const HISTORY_PAGE_SIZE = 500;
/** Set when Gmail refused the partial-response field list, so later calls ask for everything. */
let historyFieldsRejected = false;

async function getHistoryPage(client: GmailClient, startHistoryId: string, pageToken?: string) {
  if (!historyFieldsRejected) {
    try {
      return await client.getHistory(startHistoryId, undefined, pageToken, {
        maxResults: HISTORY_PAGE_SIZE,
        fields: HISTORY_FIELDS,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!/\b400\b/.test(message)) throw err;
      console.warn("[deltaSync] history fields refused, asking for full records:", message);
      historyFieldsRejected = true;
    }
  }
  return client.getHistory(startHistoryId, undefined, pageToken, { maxResults: HISTORY_PAGE_SIZE });
}

/** Tests only. */
export function resetHistoryFieldsFallback(): void {
  historyFieldsRejected = false;
}

/** Fold history records into per-thread changes. */
export function foldHistory(items: GmailHistoryItem[], into?: HistoryDelta): HistoryDelta {
  const delta: HistoryDelta = into ?? { historyId: "", threads: new Map(), newInboxMessageIds: new Set() };
  const of = (threadId: string): ThreadDelta => {
    let t = delta.threads.get(threadId);
    if (!t) {
      t = { added: [], deleted: new Set(), labelOps: [] };
      delta.threads.set(threadId, t);
    }
    return t;
  };
  for (const item of items) {
    for (const { message } of item.messagesAdded ?? []) {
      const t = of(message.threadId);
      if (!t.added.includes(message.id)) t.added.push(message.id);
      const labels = message.labelIds ?? [];
      if (labels.includes("INBOX") && labels.includes("UNREAD")) delta.newInboxMessageIds.add(message.id);
    }
    for (const { message } of item.messagesDeleted ?? []) of(message.threadId).deleted.add(message.id);
    for (const { message, labelIds } of item.labelsAdded ?? []) {
      of(message.threadId).labelOps.push({ messageId: message.id, add: labelIds ?? [], remove: [] });
    }
    for (const { message, labelIds } of item.labelsRemoved ?? []) {
      of(message.threadId).labelOps.push({ messageId: message.id, add: [], remove: labelIds ?? [] });
    }
  }
  return delta;
}

/** Read every history page since `startHistoryId`. Throws as getHistory does (404 when too old). */
export async function collectHistory(client: GmailClient, startHistoryId: string): Promise<HistoryDelta> {
  const delta: HistoryDelta = { historyId: startHistoryId, threads: new Map(), newInboxMessageIds: new Set() };
  let pageToken: string | undefined;
  do {
    const page = await getHistoryPage(client, startHistoryId, pageToken);
    delta.historyId = page.historyId;
    foldHistory(page.history ?? [], delta);
    pageToken = page.nextPageToken;
  } while (pageToken);
  return delta;
}

/** Store one fetched message and its attachments. */
export async function storeParsedMessage(accountId: string, parsed: ParsedMessage): Promise<void> {
  await upsertMessage({
    id: parsed.id,
    accountId,
    threadId: parsed.threadId,
    fromAddress: parsed.fromAddress,
    fromName: parsed.fromName,
    toAddresses: parsed.toAddresses,
    ccAddresses: parsed.ccAddresses,
    bccAddresses: parsed.bccAddresses,
    replyTo: parsed.replyTo,
    subject: parsed.subject,
    snippet: parsed.snippet,
    date: parsed.date,
    isRead: parsed.isRead,
    isStarred: parsed.isStarred,
    bodyHtml: parsed.bodyHtml,
    bodyText: parsed.bodyText,
    rawSize: parsed.rawSize,
    internalDate: parsed.internalDate,
    listUnsubscribe: parsed.listUnsubscribe,
    listUnsubscribePost: parsed.listUnsubscribePost,
    authResults: parsed.authResults,
    messageIdHeader: parsed.messageIdHeader,
    referencesHeader: parsed.referencesHeader,
    inReplyToHeader: parsed.inReplyToHeader,
    labelIds: parsed.labelIds,
  });

  await Promise.all(parsed.attachments.map((att) =>
    upsertAttachment({
      id: `${parsed.id}_${att.gmailAttachmentId}`,
      messageId: parsed.id,
      accountId,
      filename: att.filename,
      mimeType: att.mimeType,
      size: att.size,
      gmailAttachmentId: att.gmailAttachmentId,
      contentId: att.contentId,
      isInline: att.isInline,
    }),
  ));
}

/** Drop a label from every stored message of a thread (after archiving it here). */
export async function removeLabelFromStoredMessages(accountId: string, threadId: string, labelId: string): Promise<void> {
  for (const row of await getMessageLabelStates(accountId, [threadId])) {
    const labels = decodeLabelIds(row.label_ids);
    if (labels?.includes(labelId)) await setMessageLabelIds(accountId, row.id, labels.filter((l) => l !== labelId));
  }
}

export type ThreadPlan = "full" | "reconcile" | "incremental";

/** A thread as it stands after its changes were applied. */
export interface AppliedThread {
  threadId: string;
  plan: ThreadPlan;
  labelIds: string[];
  /** Messages fetched in full for this thread in this sync. */
  fetched: ParsedMessage[];
  lastFromAddress: string | null;
  lastListUnsubscribe: string | null;
}

export interface ApplyHistoryDeps {
  /** Store a fully fetched thread (labels, categorization, messages); returns its labels. */
  storeFullThread: (thread: GmailThread, parsed: ParsedMessage[]) => Promise<string[]>;
  /** Runs once per thread that still exists after its changes. */
  afterThread: (thread: AppliedThread) => Promise<void>;
  /** True when local changes are waiting to reach the server: leave the thread alone. */
  hasPendingLocalChanges: (threadId: string) => Promise<boolean>;
  /** A thread could not be fully fetched (not a 404): its new messages are missing. */
  onIncomplete?: (threadId: string) => void;
}

/**
 * How to bring one stored-or-not thread up to date.
 * `local` maps each stored message of the thread to its labels (null: unknown).
 */
export function planThread(
  delta: ThreadDelta,
  stored: boolean,
  local: Map<string, string[] | null>,
): ThreadPlan {
  if (!stored) return "full";
  if (local.size === 0) return "reconcile";
  for (const labels of local.values()) if (labels === null) return "reconcile";
  const added = new Set(delta.added);
  for (const op of delta.labelOps) {
    if (!local.has(op.messageId) && !added.has(op.messageId) && !delta.deleted.has(op.messageId)) return "reconcile";
  }
  return "incremental";
}

/** Apply label operations in order to a message's labels. */
export function applyLabelOps(labels: string[], ops: { add: string[]; remove: string[] }[]): string[] {
  const set = new Set(labels);
  for (const op of ops) {
    for (const l of op.add) set.add(l);
    for (const l of op.remove) set.delete(l);
  }
  return [...set];
}

const sameLabels = (a: string[], b: string[]) => a.length === b.length && a.every((l) => b.includes(l));

async function parallelLimit(tasks: (() => Promise<void>)[], limit: number): Promise<void> {
  let index = 0;
  const next = async (): Promise<void> => {
    while (index < tasks.length) await tasks[index++]!();
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, next));
}

interface MinimalThread {
  id: string;
  historyId?: string;
  messages?: { id: string; labelIds?: string[] }[];
}

const partError = (part: BatchPart) => new Error(`Gmail API error: ${part.status} ${part.text}`);

/**
 * Apply a history delta to the local store. Threads with local changes still
 * waiting for the server are skipped (their stored labels are forgotten, so
 * the next change to them re-reads the thread). Errors on one thread are
 * logged and do not stop the rest.
 */
export async function applyHistoryDelta(
  client: GmailClient,
  accountId: string,
  delta: HistoryDelta,
  deps: ApplyHistoryDeps,
): Promise<AppliedThread[]> {
  const threadIds: string[] = [];
  const skipped: string[] = [];
  for (const threadId of delta.threads.keys()) {
    if (await deps.hasPendingLocalChanges(threadId)) skipped.push(threadId);
    else threadIds.push(threadId);
  }
  if (skipped.length > 0) {
    console.log(`[deltaSync] Skipping ${skipped.length} thread(s) with pending local ops`);
    await clearMessageLabelIds(accountId, skipped);
    // Their new messages weren't fetched: keep the history id so the next sync, after the queue drains, picks them up.
    for (const id of skipped) deps.onIncomplete?.(id);
  }
  if (threadIds.length === 0) return [];

  const stored = await getExistingThreadIds(accountId, threadIds);
  const localByThread = new Map<string, Map<string, string[] | null>>();
  for (const row of await getMessageLabelStates(accountId, threadIds)) {
    let m = localByThread.get(row.thread_id);
    if (!m) localByThread.set(row.thread_id, (m = new Map()));
    m.set(row.id, decodeLabelIds(row.label_ids));
  }
  const localOf = (threadId: string) => localByThread.get(threadId) ?? new Map<string, string[] | null>();

  // Round 1: whole threads, current labels, and new messages, in one set of batches.
  const plans = new Map<string, ThreadPlan>();
  const calls: BatchCall[] = [];
  const callOwner: { threadId: string; messageId?: string }[] = [];
  for (const threadId of threadIds) {
    const d = delta.threads.get(threadId)!;
    const local = localOf(threadId);
    const plan = planThread(d, stored.has(threadId), local);
    plans.set(threadId, plan);
    if (plan === "full") {
      calls.push({ method: "GET", path: `/threads/${encodeURIComponent(threadId)}?format=full` });
      callOwner.push({ threadId });
    } else if (plan === "reconcile") {
      calls.push({
        method: "GET",
        path: `/threads/${encodeURIComponent(threadId)}?format=minimal&fields=${encodeURIComponent("id,historyId,messages(id,labelIds)")}`,
      });
      callOwner.push({ threadId });
    } else {
      for (const messageId of d.added) {
        if (local.has(messageId) || d.deleted.has(messageId)) continue;
        calls.push({ method: "GET", path: `/messages/${encodeURIComponent(messageId)}?format=full` });
        callOwner.push({ threadId, messageId });
      }
    }
  }
  const round1 = calls.length > 0 ? await client.batch(calls) : [];

  const threadPart = new Map<string, BatchPart>();
  const messageParts = new Map<string, Map<string, BatchPart>>();
  round1.forEach((part, i) => {
    const owner = callOwner[i]!;
    if (owner.messageId) {
      let m = messageParts.get(owner.threadId);
      if (!m) messageParts.set(owner.threadId, (m = new Map()));
      m.set(owner.messageId, part);
    } else {
      threadPart.set(owner.threadId, part);
    }
  });

  // Round 2: messages a reconciled thread has that this device lacks.
  const calls2: BatchCall[] = [];
  const owner2: { threadId: string; messageId: string }[] = [];
  for (const threadId of threadIds) {
    if (plans.get(threadId) !== "reconcile") continue;
    const part = threadPart.get(threadId);
    if (part?.status !== 200 || !part.body) continue;
    const local = localOf(threadId);
    for (const m of (part.body as MinimalThread).messages ?? []) {
      if (local.has(m.id)) continue;
      calls2.push({ method: "GET", path: `/messages/${encodeURIComponent(m.id)}?format=full` });
      owner2.push({ threadId, messageId: m.id });
    }
  }
  if (calls2.length > 0) {
    (await client.batch(calls2)).forEach((part, i) => {
      const { threadId, messageId } = owner2[i]!;
      let m = messageParts.get(threadId);
      if (!m) messageParts.set(threadId, (m = new Map()));
      m.set(messageId, part);
    });
  }

  /**
   * Store fetched messages; a 404 means it was deleted meanwhile. Other
   * failures are logged and leave the thread marked for a re-read.
   */
  const incomplete = new Set<string>();
  const storeFetched = async (threadId: string): Promise<ParsedMessage[]> => {
    const out: ParsedMessage[] = [];
    for (const [messageId, part] of messageParts.get(threadId) ?? []) {
      if (part.status === 404) continue;
      if (part.status !== 200 || !part.body) {
        console.error(`Failed to fetch message ${messageId} of thread ${threadId}:`, partError(part));
        incomplete.add(threadId);
        continue;
      }
      const parsed = parseGmailMessage(part.body as GmailMessage);
      await storeParsedMessage(accountId, parsed);
      out.push(parsed);
    }
    return out;
  };

  const applied: AppliedThread[] = [];
  await parallelLimit(
    threadIds.map((threadId) => async () => {
      try {
        const plan = plans.get(threadId)!;
        const d = delta.threads.get(threadId)!;
        const local = localOf(threadId);
        let fetched: ParsedMessage[] = [];

        if (plan === "full") {
          const part = threadPart.get(threadId)!;
          if (part.status === 404) return; // gone from the server, never stored here
          if (part.status !== 200 || !part.body) throw partError(part);
          const thread = part.body as GmailThread;
          if (!thread.messages || thread.messages.length === 0) return;
          fetched = thread.messages.map(parseGmailMessage);
          const labelIds = await deps.storeFullThread(thread, fetched);
          const keep = new Set(fetched.map((m) => m.id));
          const stale = [...local.keys()].filter((id) => !keep.has(id));
          if (stale.length > 0) await deleteMessages(accountId, stale);
          const last = fetched[fetched.length - 1]!;
          const result: AppliedThread = {
            threadId,
            plan,
            labelIds,
            fetched,
            lastFromAddress: last.fromAddress,
            lastListUnsubscribe: last.listUnsubscribe,
          };
          applied.push(result);
          await deps.afterThread(result);
          return;
        }

        if (plan === "reconcile") {
          const part = threadPart.get(threadId)!;
          if (part.status === 404) {
            // Every message is gone.
            await deleteMessages(accountId, [...local.keys()]);
            await recomputeThreadFromMessages(accountId, threadId);
            return;
          }
          if (part.status !== 200 || !part.body) throw partError(part);
          const current = new Map((part.body as MinimalThread).messages?.map((m) => [m.id, m.labelIds ?? []]) ?? []);
          const gone = [...local.keys()].filter((id) => !current.has(id));
          if (gone.length > 0) await deleteMessages(accountId, gone);
          for (const [id, labels] of current) {
            if (!local.has(id)) continue;
            const before = local.get(id);
            if (!before || !sameLabels(before, labels)) await setMessageLabelIds(accountId, id, labels);
          }
          fetched = await storeFetched(threadId);
        } else {
          const deleted = [...d.deleted].filter((id) => local.has(id));
          if (deleted.length > 0) await deleteMessages(accountId, deleted);
          fetched = await storeFetched(threadId);
          // Messages fetched just now already carry their current labels.
          const fresh = new Set(fetched.map((m) => m.id));
          const opsByMessage = new Map<string, { add: string[]; remove: string[] }[]>();
          for (const op of d.labelOps) {
            if (fresh.has(op.messageId) || d.deleted.has(op.messageId) || !local.has(op.messageId)) continue;
            const ops = opsByMessage.get(op.messageId);
            if (ops) ops.push(op);
            else opsByMessage.set(op.messageId, [op]);
          }
          for (const [messageId, ops] of opsByMessage) {
            const before = local.get(messageId) ?? [];
            const after = applyLabelOps(before, ops);
            if (!sameLabels(before, after)) await setMessageLabelIds(accountId, messageId, after);
          }
        }

        const aggregate = await recomputeThreadFromMessages(accountId, threadId);
        if (incomplete.has(threadId)) {
          deps.onIncomplete?.(threadId);
          await clearMessageLabelIds(accountId, [threadId]);
        }
        if (!aggregate) return;
        const result: AppliedThread = {
          threadId,
          plan,
          labelIds: aggregate.labelIds,
          fetched,
          lastFromAddress: aggregate.lastFromAddress,
          lastListUnsubscribe: aggregate.lastListUnsubscribe,
        };
        applied.push(result);
        await deps.afterThread(result);
      } catch (err) {
        console.error(`Failed to re-sync thread ${threadId}:`, err);
        deps.onIncomplete?.(threadId);
        // Labels may now be half-applied; re-read this thread next time it changes.
        await clearMessageLabelIds(accountId, [threadId]).catch(() => {});
      }
    }),
    10,
  );
  return applied;
}
