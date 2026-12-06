import { decodeEntities } from "@/utils/emailUtils";
import type { Thread } from "@/stores/threadStore";
import { getDb } from "./db/connection";
import { getThreadLabelIds, getThreadsByIds, splitLabelIds, type DbThread } from "./db/threads";
import { extrasKey, getAllThreadExtras, type DbThreadExtras } from "./db/threadExtras";

function toThread(t: DbThread, labelIds: string[], x: DbThreadExtras | undefined): Thread {
  return {
    id: t.id,
    accountId: t.account_id,
    subject: t.subject,
    snippet: decodeEntities(t.snippet),
    lastMessageAt: t.last_message_at ?? 0,
    messageCount: t.message_count,
    isRead: t.is_read === 1,
    isStarred: t.is_starred === 1,
    isPinned: t.is_pinned === 1,
    isMuted: t.is_muted === 1,
    hasAttachments: t.has_attachments === 1,
    labelIds,
    fromName: t.from_name,
    fromAddress: t.from_address,
    subjectOverride: x?.subject_override ?? null,
    stickyNote: x?.sticky_note ?? null,
    notify: x?.notify === 1,
    pile: x?.pile ?? null,
    stageId: x?.stage_id ?? null,
  };
}

/**
 * Fold merged threads into their target. A merged thread never gets its own
 * row; its date, unread state and message count show on the target, which
 * takes the merged thread's place in the list if it was not loaded itself.
 */
export function foldMerged(
  threads: Thread[],
  extras: Map<string, DbThreadExtras>,
  missingTargets: Map<string, Thread>,
): Thread[] {
  const out: Thread[] = [];
  const byKey = new Map<string, Thread>();
  const counts = new Map<string, number>();
  for (const x of extras.values()) {
    if (!x.merged_into) continue;
    const key = extrasKey(x.account_id, x.merged_into);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const place = (t: Thread) => {
    const key = extrasKey(t.accountId, t.id);
    const copy = { ...t, mergedCount: counts.get(key) ?? 0 };
    byKey.set(key, copy);
    out.push(copy);
    return copy;
  };
  const merged: { thread: Thread; targetKey: string }[] = [];
  for (const t of threads) {
    const target = extras.get(extrasKey(t.accountId, t.id))?.merged_into;
    if (target) merged.push({ thread: t, targetKey: extrasKey(t.accountId, target) });
    else place(t);
  }
  for (const { thread, targetKey } of merged) {
    let target = byKey.get(targetKey);
    if (!target) {
      const missing = missingTargets.get(targetKey);
      if (!missing) continue;
      target = place(missing);
    }
    target.lastMessageAt = Math.max(target.lastMessageAt, thread.lastMessageAt);
    target.isRead = target.isRead && thread.isRead;
    target.messageCount += thread.messageCount;
    target.hasAttachments = target.hasAttachments || thread.hasAttachments;
  }
  if (merged.length > 0) {
    out.sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.lastMessageAt - a.lastMessageAt);
  }
  return out;
}

/** Turn thread rows into list threads: labels, local extras, merges folded. */
export async function mapDbThreads(dbThreads: DbThread[]): Promise<Thread[]> {
  // List queries carry each thread's labels inline. Other rows read them in one
  // query for large loads, or one query per thread for small ones.
  const inline = dbThreads.length > 0 && dbThreads.every((t) => t.label_ids !== undefined);
  let labelsByThread: Map<string, string[]> | null = null;
  if (!inline && dbThreads.length > 100) {
    const db = await getDb();
    const rows = await db.select<{ account_id: string; thread_id: string; label_id: string }[]>(
      "SELECT account_id, thread_id, label_id FROM thread_labels",
    );
    labelsByThread = new Map();
    for (const r of rows) {
      const key = extrasKey(r.account_id, r.thread_id);
      const list = labelsByThread.get(key);
      if (list) list.push(r.label_id);
      else labelsByThread.set(key, [r.label_id]);
    }
  }
  const extras = await getAllThreadExtras().catch(() => new Map<string, DbThreadExtras>());
  const known = (t: DbThread): string[] | null =>
    t.label_ids !== undefined
      ? splitLabelIds(t.label_ids)
      : labelsByThread
        ? labelsByThread.get(extrasKey(t.account_id, t.id)) ?? []
        : null;
  const build = async (t: DbThread) =>
    toThread(t, known(t) ?? (await getThreadLabelIds(t.account_id, t.id)), extras.get(extrasKey(t.account_id, t.id)));
  // Without per-thread queries there is nothing to await: skip a promise per thread.
  const threads = inline || labelsByThread
    ? dbThreads.map((t) => toThread(t, known(t)!, extras.get(extrasKey(t.account_id, t.id))))
    : await Promise.all(dbThreads.map(build));

  // Targets of merged threads that this page did not load.
  const loaded = new Set(threads.map((t) => extrasKey(t.accountId, t.id)));
  const missing = new Map<string, Thread>();
  for (const t of threads) {
    const target = extras.get(extrasKey(t.accountId, t.id))?.merged_into;
    if (!target) continue;
    const key = extrasKey(t.accountId, target);
    if (loaded.has(key) || missing.has(key)) continue;
    const [row] = await getThreadsByIds([target], t.accountId);
    if (row) missing.set(key, await build(row));
  }
  return foldMerged(threads, extras, missing);
}

/**
 * Full list threads for (account, thread) refs, in the refs' order, with a few
 * batched queries instead of several per thread. Used for smart folders.
 */
export async function mapThreadRefs(refs: { account_id: string; thread_id: string }[]): Promise<Thread[]> {
  const order = new Map<string, number>();
  const byAccount = new Map<string, string[]>();
  for (const r of refs) {
    const key = extrasKey(r.account_id, r.thread_id);
    if (order.has(key)) continue;
    order.set(key, order.size);
    const ids = byAccount.get(r.account_id);
    if (ids) ids.push(r.thread_id);
    else byAccount.set(r.account_id, [r.thread_id]);
  }
  const rows: DbThread[] = [];
  for (const [accountId, ids] of byAccount) rows.push(...(await getThreadsByIds(ids, accountId)));
  const threads = await mapDbThreads(rows);
  const rank = (t: Thread) => order.get(extrasKey(t.accountId, t.id)) ?? Number.MAX_SAFE_INTEGER;
  return threads.sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || rank(a) - rank(b));
}
