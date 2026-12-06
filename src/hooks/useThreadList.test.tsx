import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { useThreadStore, type Thread } from "@/stores/threadStore";
import { createTestQueryClient, withQueryClient } from "@/test/queryClient";
import { INBOX_VIEW, makeThread } from "@/test/threadViews";
import { installThreadViewFeed, resetThreadViews, runThreadChange, threadKey } from "@/services/threads/threadCollections";
import { invalidateAfterSync } from "@/services/query/invalidation";
import { PAGE_SIZE } from "@/services/threads/threadViewQuery";
import type { ThreadViewKey } from "@/services/query/keys";
import { useThreadList } from "./useThreadList";

/** Reads the fields during render, as EmailList does (query results track what a component reads). */
function useList(view: ThreadViewKey | null) {
  const q = useThreadList(view);
  return { hasNextPage: q.hasNextPage, fetchNextPage: q.fetchNextPage };
}

let mailbox: Thread[] = [];
const getThreadsForAccount = vi.fn(async (_account: string | null, _label?: string, limit = 50, offset = 0) =>
  mailbox.slice(offset, offset + limit),
);
vi.mock("@/services/db/threads", () => ({
  getThreadsForAccount: (...args: Parameters<typeof getThreadsForAccount>) => getThreadsForAccount(...args),
  getThreadsForCategory: vi.fn(async () => []),
  getThreadsByIds: vi.fn(async () => []),
}));
// The rows above are already list threads.
vi.mock("@/services/threadMapper", () => ({
  mapDbThreads: async (rows: Thread[]) => rows,
  mapThreadRefs: async () => [],
}));

const ids = () => useThreadStore.getState().threads.map((t) => t.id);

describe("useThreadList", () => {
  const client = createTestQueryClient();
  let stopFeed: () => void;
  const wrapper = ({ children }: { children: ReactNode }) => withQueryClient(children, client);

  beforeEach(() => {
    client.clear();
    stopFeed = installThreadViewFeed(client);
    mailbox = Array.from({ length: 120 }, (_, i) => makeThread(`t${i}`));
    getThreadsForAccount.mockClear();
    useThreadStore.setState({ threads: [], threadMap: new Map(), selectedThreadIds: new Set() });
  });

  afterEach(() => {
    stopFeed();
    resetThreadViews();
  });

  it("loads the first page into the store", async () => {
    const { result } = renderHook(() => useList(INBOX_VIEW), { wrapper });
    await waitFor(() => expect(ids()).toHaveLength(PAGE_SIZE));
    expect(ids()[0]).toBe("t0");
    expect(result.current.hasNextPage).toBe(true);
  });

  it("appends the next page on demand and stops at the end", async () => {
    const { result } = renderHook(() => useList(INBOX_VIEW), { wrapper });
    await waitFor(() => expect(ids()).toHaveLength(50));
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(ids()).toHaveLength(100));
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(ids()).toHaveLength(120));
    await waitFor(() => expect(result.current.hasNextPage).toBe(false));
    // Each later page re-reads the one before it, so rows shifted up by archiving aren't skipped.
    expect(getThreadsForAccount).toHaveBeenLastCalledWith("acct-1", "INBOX", 100, 50, "all", false);
  });

  it("doesn't skip threads that moved up after some were archived", async () => {
    const { result } = renderHook(() => useList(INBOX_VIEW), { wrapper });
    await waitFor(() => expect(ids()).toHaveLength(50));
    await act(() => runThreadChange({ keys: ["t0", "t1", "t2"].map((t) => threadKey("acct-1", t)), remove: true }, async () => {
      mailbox = mailbox.slice(3);
    }));
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(ids()).toContain("t50"));
    expect(ids()).toContain("t52");
  });

  it("loads the whole folder at once for grouping", async () => {
    const view: ThreadViewKey = { ...INBOX_VIEW, full: true };
    const { result } = renderHook(() => useList(view), { wrapper });
    await waitFor(() => expect(ids()).toHaveLength(120));
    expect(result.current.hasNextPage).toBe(false);
  });

  it("shows optimistic changes in the store in the same tick", async () => {
    renderHook(() => useList(INBOX_VIEW), { wrapper });
    await waitFor(() => expect(ids()).toHaveLength(50));
    let release!: () => void;
    const done = runThreadChange({ keys: [threadKey("acct-1", "t1")], remove: true }, () => new Promise<void>((r) => (release = r)));
    expect(ids()).not.toContain("t1");
    release();
    await done;
    expect(ids()).not.toContain("t1");
  });

  it("refreshes after a sync without emptying the list", async () => {
    renderHook(() => useList(INBOX_VIEW), { wrapper });
    await waitFor(() => expect(ids()).toHaveLength(50));
    mailbox = [makeThread("new"), ...mailbox];
    const seen: number[] = [];
    const unsub = useThreadStore.subscribe((s) => seen.push(s.threads.length));
    await act(() => invalidateAfterSync(client));
    await waitFor(() => expect(ids()[0]).toBe("new"));
    unsub();
    expect(seen.every((n) => n > 0)).toBe(true);
  });

  it("shows a list seen before at once when going back to it", async () => {
    const { rerender } = renderHook(({ view }) => useThreadList(view), {
      wrapper,
      initialProps: { view: INBOX_VIEW },
    });
    await waitFor(() => expect(ids()).toHaveLength(50));
    const starred: ThreadViewKey = { ...INBOX_VIEW, labelId: "STARRED" };
    rerender({ view: starred });
    await waitFor(() => expect(getThreadsForAccount).toHaveBeenCalledWith("acct-1", "STARRED", 50, 0, "all", false));
    rerender({ view: INBOX_VIEW });
    // From the cache, before any refetch resolves.
    expect(ids()).toHaveLength(50);
  });

  it("clears the list when there is no view", () => {
    useThreadStore.getState().setThreads([makeThread("x")]);
    renderHook(() => useThreadList(null), { wrapper });
    expect(ids()).toEqual([]);
  });
});
