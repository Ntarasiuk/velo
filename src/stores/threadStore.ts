import { createStore } from "./createStore";
import { useAccountStore } from "./accountStore";
import { applyThreadChange, isThreadListed, listOrderOf, threadKey } from "@/services/threads/threadCollections";

export interface Thread {
  id: string;
  accountId: string;
  subject: string | null;
  snippet: string | null;
  lastMessageAt: number;
  messageCount: number;
  isRead: boolean;
  isStarred: boolean;
  isPinned: boolean;
  isMuted: boolean;
  hasAttachments: boolean;
  labelIds: string[];
  fromName: string | null;
  fromAddress: string | null;
  // Local extras (thread_extras); absent on threads nobody touched.
  /** The user's own title; `subject` stays as received. */
  subjectOverride?: string | null;
  stickyNote?: string | null;
  notify?: boolean;
  pile?: "reply_later" | "set_aside" | null;
  stageId?: string | null;
  /** How many other threads were merged into this one. */
  mergedCount?: number;
}


interface ThreadState {
  threads: Thread[];
  threadMap: Map<string, Thread>;
  selectedThreadId: string | null;
  selectedThreadIds: Set<string>;
  searchQuery: string;
  searchThreadIds: Set<string> | null; // null = no active search
  setThreads: (threads: Thread[]) => void;
  selectThread: (id: string | null) => void;
  toggleThreadSelection: (id: string) => void;
  selectThreadRange: (id: string) => void;
  clearMultiSelect: () => void;
  selectAll: () => void;
  selectAllFromHere: () => void;
  updateThread: (id: string, updates: Partial<Thread>) => void;
  removeThread: (id: string) => void;
  removeThreads: (ids: string[]) => void;
  /** Drop threads from the selection (single and multi) without touching the list. */
  deselectThreads: (ids: string[]) => void;
  setSearch: (query: string, threadIds: Set<string> | null) => void;
  clearSearch: () => void;
}

/**
 * In the all-accounts view the list mixes accounts, while every action works
 * on the active one. Make the thread's account active before acting on it.
 * A multi-selection can span accounts: use `threadAccountId` per thread there.
 */
export function focusThreadAccount(threadId: string): void {
  const thread = useThreadStore.getState().threadMap.get(threadId);
  if (thread) useAccountStore.getState().setActiveAccount(thread.accountId);
}

/** Account a thread belongs to, for actions on a selection that may span accounts. */
export function threadAccountId(threadId: string, fallback: string): string {
  return useThreadStore.getState().threadMap.get(threadId)?.accountId ?? fallback;
}

export const useThreadStore = createStore<ThreadState>((set, get) => ({
  threads: [],
  threadMap: new Map(),
  selectedThreadId: null,
  selectedThreadIds: new Set(),
  searchQuery: "",
  searchThreadIds: null,

  // Fed by the active list's live query (useThreadList). A multi-selection keeps only rows still listed.
  setThreads: (threads) =>
    set((state) => {
      const threadMap = new Map(threads.map((t) => [t.id, t]));
      let selectedThreadIds = state.selectedThreadIds;
      if (selectedThreadIds.size > 0 && [...selectedThreadIds].some((id) => !threadMap.has(id))) {
        selectedThreadIds = new Set([...selectedThreadIds].filter((id) => threadMap.has(id)));
      }
      return { threads, threadMap, selectedThreadIds };
    }),
  selectThread: (selectedThreadId) => set({ selectedThreadId, selectedThreadIds: new Set() }),
  toggleThreadSelection: (id) =>
    set((state) => {
      const next = new Set(state.selectedThreadIds);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return { selectedThreadIds: next };
    }),
  selectThreadRange: (id) => {
    const state = get();
    const threads = state.threads;
    // Find the anchor: last selected thread or the currently viewed thread
    const anchor = state.selectedThreadId ?? [...state.selectedThreadIds].pop();
    if (!anchor) {
      set({ selectedThreadIds: new Set([id]) });
      return;
    }
    const anchorIdx = threads.findIndex((t) => t.id === anchor);
    const targetIdx = threads.findIndex((t) => t.id === id);
    if (anchorIdx === -1 || targetIdx === -1) return;
    const start = Math.min(anchorIdx, targetIdx);
    const end = Math.max(anchorIdx, targetIdx);
    const rangeIds = threads.slice(start, end + 1).map((t) => t.id);
    set((s) => ({
      selectedThreadIds: new Set([...s.selectedThreadIds, ...rangeIds]),
    }));
  },
  clearMultiSelect: () => set({ selectedThreadIds: new Set() }),
  selectAll: () => {
    const threads = get().threads;
    set({ selectedThreadIds: new Set(threads.map((t) => t.id)) });
  },
  selectAllFromHere: () => {
    const { threads, selectedThreadId } = get();
    const idx = threads.findIndex((t) => t.id === selectedThreadId);
    const startIdx = idx === -1 ? 0 : idx;
    const ids = threads.slice(startIdx).map((t) => t.id);
    set((s) => ({
      selectedThreadIds: new Set([...s.selectedThreadIds, ...ids]),
    }));
  },
  updateThread: (id, updates) => {
    const existing = get().threadMap.get(id);
    if (!existing) return;
    // Skip no-op updates (bulk actions touch thousands of threads that aren't loaded or already match).
    if ((Object.keys(updates) as (keyof Thread)[]).every((k) => existing[k] === updates[k])) return;
    const key = threadKey(existing.accountId, id);
    if (isThreadListed(key)) {
      // The list collection owns the row: change it there, and the live query brings it back here.
      applyThreadChange({
        keys: [key],
        update: (d) => {
          Object.assign(d, updates);
          if ("isPinned" in updates) d.listOrder = listOrderOf(d.rank, d.isPinned);
        },
      });
      return;
    }
    set((state) => {
      const threads = state.threads.map((t) => (t.id === id ? { ...t, ...updates } : t));
      const threadMap = new Map(state.threadMap);
      threadMap.set(id, { ...existing, ...updates });
      return { threads, threadMap };
    });
  },
  removeThread: (id) => get().removeThreads([id]),
  removeThreads: (ids) => {
    const { threadMap } = get();
    const listed: string[] = [];
    for (const id of ids) {
      const t = threadMap.get(id);
      if (t && isThreadListed(threadKey(t.accountId, id))) listed.push(threadKey(t.accountId, id));
    }
    const idsSet = new Set(ids);
    // Selection first, so rows leaving the list are never shown as selected.
    get().deselectThreads(ids);
    // Listed rows leave through their collections; the live query updates `threads`.
    if (listed.length > 0) applyThreadChange({ keys: listed, remove: true });
    if (listed.length === ids.length) return;
    set((state) => {
      const map = new Map(state.threadMap);
      for (const id of ids) map.delete(id);
      return { threads: state.threads.filter((t) => !idsSet.has(t.id)), threadMap: map };
    });
  },
  deselectThreads: (ids) =>
    set((state) => {
      const idsSet = new Set(ids);
      const touchesMulti = ids.some((id) => state.selectedThreadIds.has(id));
      const touchesSingle = state.selectedThreadId !== null && idsSet.has(state.selectedThreadId);
      if (!touchesMulti && !touchesSingle) return state;
      const next = touchesMulti ? new Set([...state.selectedThreadIds].filter((id) => !idsSet.has(id))) : state.selectedThreadIds;
      return { selectedThreadId: touchesSingle ? null : state.selectedThreadId, selectedThreadIds: next };
    }),
  setSearch: (query, threadIds) => set({ searchQuery: query, searchThreadIds: threadIds }),
  clearSearch: () => set({ searchQuery: "", searchThreadIds: null }),
}));
