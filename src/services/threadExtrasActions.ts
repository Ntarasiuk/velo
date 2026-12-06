import { useThreadStore, type Thread } from "@/stores/threadStore";
import { recordSignal } from "@/services/signals";
import {
  getMergedChildIds,
  getThreadExtras,
  patchThreadExtras,
  type ExtrasPatch,
  type Pile,
} from "./db/threadExtras";
import { getDb } from "./db/connection";
import { isThreadListed, runThreadChange, threadKey } from "./threads/threadCollections";

/** Fired when piles, stages, notes or screener state change, so counts and views refresh. */
export const EXTRAS_CHANGED = "velo-extras-changed";
const changed = () => window.dispatchEvent(new Event(EXTRAS_CHANGED));

/** Show the change on the thread's rows at once; it rolls back if the save fails. */
async function apply(thread: Pick<Thread, "id" | "accountId">, patch: ExtrasPatch, ui: Partial<Thread>): Promise<void> {
  const key = threadKey(thread.accountId, thread.id);
  // A thread no list holds (a thread window) lives only in the store.
  if (!isThreadListed(key)) useThreadStore.getState().updateThread(thread.id, ui);
  await runThreadChange({ keys: [key], update: (d) => { Object.assign(d, ui); } }, () =>
    patchThreadExtras(thread.accountId, thread.id, patch),
  );
  changed();
}

/** Give a thread your own title. Empty restores the received subject. */
export function renameThread(thread: Thread, title: string): Promise<void> {
  const value = title.trim() && title.trim() !== (thread.subject ?? "") ? title.trim() : null;
  return apply(thread, { subject_override: value }, { subjectOverride: value });
}

/** A short note shown on the thread's row in the list. */
export function setStickyNote(thread: Thread, note: string): Promise<void> {
  const value = note.trim() || null;
  return apply(thread, { sticky_note: value }, { stickyNote: value });
}

export function setThreadNotify(thread: Thread, notify: boolean): Promise<void> {
  return apply(thread, { notify: notify ? 1 : 0 }, { notify });
}

/** Put a thread on the Reply Later or Set Aside pile, or take it off with null. */
export function setPile(thread: Pick<Thread, "id" | "accountId">, pile: Pile | null): Promise<void> {
  recordSignal(pile ? "pile" : "unpile", thread.accountId, thread.id, { pile });
  return apply(thread, { pile, pile_at: pile ? Math.floor(Date.now() / 1000) : null }, { pile });
}

export function setStage(thread: Thread, stageId: string | null): Promise<void> {
  return apply(thread, { stage_id: stageId }, { stageId });
}

/** Called after a reply is sent: takes the thread, or the one it is merged into, off Reply Later. */
export async function clearReplyLater(accountId: string, threadId: string): Promise<void> {
  let extras = await getThreadExtras(accountId, threadId);
  let targetId = threadId;
  if (extras?.merged_into) {
    targetId = extras.merged_into;
    extras = await getThreadExtras(accountId, targetId);
  }
  if (extras?.pile !== "reply_later") return;
  await patchThreadExtras(accountId, targetId, { pile: null, pile_at: null });
  useThreadStore.getState().updateThread(targetId, { pile: null });
  changed();
}

/**
 * Merge threads into `target` for this app only. The others disappear from
 * lists and their messages read as part of the target. Same account only.
 */
export async function mergeThreads(target: Thread, others: Thread[]): Promise<number> {
  const sources = others.filter((t) => t.id !== target.id && t.accountId === target.accountId);
  if (sources.length === 0) return 0;
  // The target stands on its own: if it was merged into something, that ends here.
  await patchThreadExtras(target.accountId, target.id, { merged_into: null });
  const db = await getDb();
  for (const source of sources) {
    // Keep merges one level deep: whatever was merged into the source moves to the target.
    await db.execute(
      "UPDATE thread_extras SET merged_into = $3 WHERE account_id = $1 AND merged_into = $2",
      [source.accountId, source.id, target.id],
    );
    await patchThreadExtras(source.accountId, source.id, { merged_into: target.id });
  }
  const store = useThreadStore.getState();
  store.removeThreads(sources.map((t) => t.id));
  const children = await getMergedChildIds(target.accountId, target.id);
  store.updateThread(target.id, {
    mergedCount: children.length,
    messageCount: target.messageCount + sources.reduce((n, t) => n + t.messageCount, 0),
    isRead: target.isRead && sources.every((t) => t.isRead),
    lastMessageAt: Math.max(target.lastMessageAt, ...sources.map((t) => t.lastMessageAt)),
  });
  changed();
  return sources.length;
}

/** Undo every merge into this thread. */
export async function unmergeThread(thread: Thread): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE thread_extras SET merged_into = NULL WHERE account_id = $1 AND merged_into = $2",
    [thread.accountId, thread.id],
  );
  useThreadStore.getState().updateThread(thread.id, { mergedCount: 0 });
  changed();
  window.dispatchEvent(new Event("velo-sync-done"));
}
