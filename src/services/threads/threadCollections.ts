import {
  BTreeIndex,
  createCollection,
  createLiveQueryCollection,
  createTransaction,
  eq,
  type Collection,
  type PendingMutation,
} from "@tanstack/react-db";
import { hashKey, type InfiniteData, type QueryClient, type QueryKey } from "@tanstack/react-query";
import type { Thread } from "@/stores/threadStore";
import type { ThreadViewKey } from "@/services/query/keys";

/**
 * Thread lists as TanStack DB collections.
 *
 * Each cached list (a TanStack Query result for one view key) has a collection
 * holding its threads, keyed `${accountId}:${threadId}` because thread ids are
 * only unique within an account. Query results flow in as synced rows (see
 * `installThreadViewFeed`); actions change rows optimistically through
 * `runThreadChange`, which rolls them back when the action fails. Screens read
 * a list through a live query over its collection: filtered by read state and
 * ordered by `listOrder`, the row's place in the list with pinned rows first.
 *
 * Collections are per view rather than one shared table because a live query
 * that joins a shared table to a per-view membership table costs ~400 ms for a
 * 16k-thread folder in this TanStack DB release, while an indexed `orderBy`
 * over a view's own collection costs ~80 ms (and ~1 ms for a 50-row page).
 */

export type ThreadKey = string;
export const threadKey = (accountId: string, threadId: string): ThreadKey => `${accountId}:${threadId}`;

/** A thread as one list holds it. `rank` is its position in the query result. */
export type ViewThread = Thread & { rank: number; listOrder: number };

/** One page of a thread list query; `raw` counts SQL rows before merged threads fold away. */
export interface ThreadPage {
  threads: Thread[];
  raw: number;
}
export type ThreadListData = InfiniteData<ThreadPage, number>;

const PINNED_FIRST = -1_000_000_000;
/** Pinned rows sort ahead of the rest; pinning a row moves it there at once. */
export const listOrderOf = (rank: number, isPinned: boolean): number => (isPinned ? PINNED_FIRST + rank : rank);

type SyncParams = Parameters<NonNullable<Parameters<typeof createCollection<ViewThread, string>>[0]["sync"]>["sync"]>[0];

type ViewCollection = Collection<ViewThread, string>;

interface ThreadViewEntry {
  hash: string;
  view: ThreadViewKey;
  collection: ViewCollection;
  live: Collection<ViewThread, string | number>;
  refs: number;
  /** The query data last written into the collection, to skip repeats. */
  lastData: ThreadListData | undefined;
  /** Called after each new query result is written, even one that changed no row. */
  onData: Set<() => void>;
  apply: (data: ThreadListData | undefined) => void;
  confirm: (mutations: PendingMutation[]) => void;
  dispose: () => void;
}

const entries = new Map<string, ThreadViewEntry>();
/** Released views kept warm, oldest first. Their rows still follow actions. */
const idle: string[] = [];
const MAX_IDLE = 4;

const SAME_FIELDS: (keyof Thread)[] = [
  "subject", "snippet", "lastMessageAt", "messageCount", "isRead", "isStarred", "isPinned", "isMuted",
  "hasAttachments", "fromName", "fromAddress", "subjectOverride", "stickyNote", "notify", "pile", "stageId",
  "mergedCount",
];

function sameRow(a: ViewThread, b: ViewThread): boolean {
  if (a.listOrder !== b.listOrder || a.rank !== b.rank) return false;
  for (const f of SAME_FIELDS) if (a[f] !== b[f]) return false;
  const la = a.labelIds;
  const lb = b.labelIds;
  if (la.length !== lb.length) return false;
  for (let i = 0; i < la.length; i++) if (la[i] !== lb[i]) return false;
  return true;
}

/** Rows without TanStack DB's virtual `$` props, for writing back as synced state. */
function plainRow(row: object): ViewThread {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (k[0] !== "$") out[k] = v;
  return out as unknown as ViewThread;
}

/** Query pages to list rows in order, dropping repeats (a page can shift while new mail arrives). */
export function flattenPages(data: ThreadListData | undefined): ViewThread[] {
  if (!data) return [];
  const seen = new Set<string>();
  const rows: ViewThread[] = [];
  for (const page of data.pages) {
    for (const t of page.threads) {
      const key = threadKey(t.accountId, t.id);
      if (seen.has(key)) continue;
      seen.add(key);
      const rank = rows.length;
      rows.push({ ...t, rank, listOrder: listOrderOf(rank, t.isPinned) });
    }
  }
  return rows;
}

function createEntry(hash: string, view: ThreadViewKey): ThreadViewEntry {
  let writer: SyncParams | null = null;
  // Mirror of the synced rows (what queries and confirmed actions wrote), for cheap diffs.
  const synced = new Map<string, ViewThread>();

  const collection = createCollection<ViewThread, string>({
    id: `threads:${hash}`,
    getKey: (t) => threadKey(t.accountId, t.id),
    startSync: true,
    // The registry decides when a list is dropped.
    gcTime: 0,
    sync: {
      rowUpdateMode: "full",
      sync: (params) => {
        writer = params;
        params.markReady();
        return () => {
          writer = null;
        };
      },
    },
  });
  // Lets the live query's orderBy + limit walk the index instead of sorting every row.
  collection.createIndex((t) => t.listOrder, { indexType: BTreeIndex });

  const readFilter = view.readFilter;
  const live = createLiveQueryCollection({
    id: `threads-live:${hash}`,
    startSync: true,
    gcTime: 0,
    query: (q) => {
      const from = q.from({ t: collection });
      const filtered =
        readFilter === "unread"
          ? from.where(({ t }) => eq(t.isRead, false))
          : readFilter === "read"
            ? from.where(({ t }) => eq(t.isRead, true))
            : from;
      // A limit makes the ordered read use the listOrder index (much faster for big folders).
      return filtered.orderBy(({ t }) => t.listOrder, "asc").limit(Number.MAX_SAFE_INTEGER);
    },
  }) as unknown as Collection<ViewThread, string | number>;

  /** Write one query result as synced rows: only the rows that differ from the last result. */
  const write = (data: ThreadListData) => {
    if (!writer) return;
    const rows = flattenPages(data);
    const w = writer;
    let open = false;
    const begin = () => {
      if (!open) {
        w.begin();
        open = true;
      }
    };
    const next = new Set<string>();
    for (const row of rows) {
      const key = threadKey(row.accountId, row.id);
      next.add(key);
      const prev = synced.get(key);
      if (prev && sameRow(prev, row)) continue;
      begin();
      w.write(prev ? { type: "update", value: row } : { type: "insert", value: row });
      synced.set(key, row);
    }
    for (const key of synced.keys()) {
      if (next.has(key)) continue;
      begin();
      w.write({ type: "delete", key });
      synced.delete(key);
    }
    if (open) w.commit();
  };

  const entry: ThreadViewEntry = {
    hash,
    view,
    collection,
    live,
    refs: 0,
    lastData: undefined,
    onData: new Set(),
    apply(data) {
      if (data === entry.lastData) return;
      entry.lastData = data;
      if (!writer || !data) return;
      try {
        write(data);
      } finally {
        for (const fn of entry.onData) fn();
      }
    },
    confirm(mutations) {
      const w = writer;
      if (!w) return;
      let open = false;
      for (const m of mutations) {
        if ((m.collection as unknown) !== collection) continue;
        const key = m.key as string;
        if (m.type === "delete") {
          if (!synced.has(key)) continue;
          if (!open) w.begin();
          open = true;
          w.write({ type: "delete", key });
          synced.delete(key);
        } else if (m.type === "insert") {
          const row = plainRow(m.modified as object);
          if (!open) w.begin();
          open = true;
          w.write({ type: synced.has(key) ? "update" : "insert", value: row });
          synced.set(key, row);
        } else if (m.type === "update") {
          // A refetch may have dropped the row meanwhile; it stays dropped.
          if (!synced.has(key)) continue;
          const row = plainRow(m.modified as object);
          if (!open) w.begin();
          open = true;
          w.write({ type: "update", value: row });
          synced.set(key, row);
        }
      }
      if (open) w.commit();
    },
    dispose() {
      void live.cleanup();
      void collection.cleanup();
    },
  };
  return entry;
}

/**
 * Take a reference to the collection behind one list query. It starts with
 * whatever the query cache already holds, so a list seen recently shows at once.
 */
export function acquireThreadView(client: QueryClient, queryKey: QueryKey, view: ThreadViewKey): ThreadViewEntry {
  const hash = hashKey(queryKey);
  let entry = entries.get(hash);
  if (!entry) {
    entry = createEntry(hash, view);
    entries.set(hash, entry);
  }
  const at = idle.indexOf(hash);
  if (at !== -1) idle.splice(at, 1);
  entry.refs++;
  entry.apply(client.getQueryData<ThreadListData>(queryKey));
  return entry;
}

export function releaseThreadView(entry: ThreadViewEntry): void {
  entry.refs = Math.max(0, entry.refs - 1);
  if (entry.refs > 0) return;
  idle.push(entry.hash);
  while (idle.length > MAX_IDLE) {
    const hash = idle.shift()!;
    const old = entries.get(hash);
    if (old && old.refs === 0) {
      entries.delete(hash);
      old.dispose();
    }
  }
}

/**
 * Feed list query results into their collections as they arrive, outside
 * React, so a result reaches the screen in one render.
 */
export function installThreadViewFeed(client: QueryClient): () => void {
  return client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated") return;
    const entry = entries.get(event.query.queryHash);
    if (entry) entry.apply(event.query.state.data as ThreadListData | undefined);
  });
}

// ---------------------------------------------------------------------------
// Optimistic changes
// ---------------------------------------------------------------------------

export interface ThreadChange {
  keys: ThreadKey[];
  /** Change each row in place (Immer-style draft). */
  update?: (draft: ViewThread) => void;
  /** Take the rows out of every list that holds them. */
  remove?: boolean;
}

/** The persistence step reported failure without throwing; the change rolls back. */
class ChangeRejected<T> extends Error {
  constructor(readonly result: T) {
    super("Thread change rejected");
  }
}

function locate(keys: ThreadKey[]): [ViewCollection, ThreadKey[]][] {
  const out: [ViewCollection, ThreadKey[]][] = [];
  for (const entry of entries.values()) {
    const c = entry.collection;
    const held = keys.filter((k) => c.has(k));
    if (held.length > 0) out.push([c, held]);
  }
  return out;
}

/** True when some list on hand holds this thread. */
export function isThreadListed(key: ThreadKey): boolean {
  for (const entry of entries.values()) if (entry.collection.has(key)) return true;
  return false;
}

function confirmAll(mutations: PendingMutation[]): void {
  for (const entry of entries.values()) entry.confirm(mutations);
}

/**
 * Apply `change` to every list holding the threads at once, then run
 * `persist` (the transaction's mutationFn). When it resolves the change becomes the lists' confirmed state;
 * when it throws (or `isFailure` says its result is a failure) every row goes
 * back to how it was. Threads no list holds skip straight to `persist`.
 *
 * Keep `persist` short: while it runs, TanStack DB holds back query results
 * for the lists it touches, so they land together with the confirmation.
 */
export interface RunOptions<T> {
  /** A result that means the action failed without throwing (emailActions' `{ success: false }`). */
  isFailure?: (result: T) => boolean;
  /**
   * Applied when the action fails but no row changed optimistically, because
   * the rows already showed the new state (a bulk action set them up front).
   */
  revert?: ThreadChange;
}

export async function runThreadChange<T>(
  change: ThreadChange,
  persist: () => Promise<T>,
  { isFailure, revert }: RunOptions<T> = {},
): Promise<T> {
  const persistUnapplied = async () => {
    const result = await persist();
    if (revert && isFailure?.(result)) applyThreadChange(revert);
    return result;
  };
  const targets = locate(change.keys);
  if (targets.length === 0) return persistUnapplied();

  let result!: T;
  const tx = createTransaction({
    autoCommit: false,
    mutationFn: async ({ transaction }) => {
      result = await persist();
      if (isFailure?.(result)) throw new ChangeRejected(result);
      confirmAll(transaction.mutations as unknown as PendingMutation[]);
    },
  });
  tx.mutate(() => {
    for (const [collection, keys] of targets) {
      if (change.remove) collection.delete(keys);
      else if (change.update) {
        const update = change.update;
        collection.update(keys, (drafts) => {
          for (const d of drafts) update(d);
        });
      }
    }
  });
  // Nothing actually changed (the rows already match): there is nothing to roll back.
  if (tx.mutations.length === 0) {
    tx.rollback();
    return persistUnapplied();
  }
  try {
    await tx.commit();
  } catch (err) {
    if (err instanceof ChangeRejected) return err.result as T;
    throw err;
  }
  return result;
}

/** A change that is already saved (or only ever local): applied and confirmed in one step. */
export function applyThreadChange(change: ThreadChange): void {
  void runThreadChange(change, async () => undefined).catch((err) => console.error("Thread list update failed:", err));
}

/**
 * Show a thread that is not in the list on screen at the end of it (opening a
 * conversation from the contact sidebar). Like any local row it lasts until
 * the list next reloads. Returns false when no list is on screen.
 */
export function appendToOpenLists(thread: Thread): boolean {
  const key = threadKey(thread.accountId, thread.id);
  const targets = [...entries.values()].filter((e) => e.refs > 0 && !e.collection.has(key));
  if (targets.length === 0) return [...entries.values()].some((e) => e.refs > 0);
  const tx = createTransaction({
    mutationFn: async ({ transaction }) => confirmAll(transaction.mutations as unknown as PendingMutation[]),
  });
  tx.mutate(() => {
    for (const { collection } of targets) {
      collection.insert({ ...thread, rank: collection.size, listOrder: Number.MAX_SAFE_INTEGER - 1 });
    }
  });
  tx.when("settled").catch((err: unknown) => console.error("Failed to show thread:", err));
  return true;
}

/** For tests: drop every list collection. */
export function resetThreadViews(): void {
  for (const entry of entries.values()) entry.dispose();
  entries.clear();
  idle.length = 0;
}
