import { describe, it, expect, afterEach, vi } from "vitest";
import { queryKeys, type ThreadViewKey } from "@/services/query/keys";
import { createTestQueryClient } from "@/test/queryClient";
import { INBOX_VIEW, makeThread, seedThreadList } from "@/test/threadViews";
import {
  acquireThreadView,
  applyThreadChange,
  flattenPages,
  installThreadViewFeed,
  isThreadListed,
  listOrderOf,
  releaseThreadView,
  resetThreadViews,
  runThreadChange,
  threadKey,
  type ThreadListData,
} from "./threadCollections";

const page = (...threads: ReturnType<typeof makeThread>[]): ThreadListData => ({
  pages: [{ threads, raw: threads.length }],
  pageParams: [0],
});

/** A promise to settle by hand, to look at the rows while an action is in flight. */
function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => resetThreadViews());

describe("flattenPages", () => {
  it("ranks rows in page order, pinned first, and drops repeats across pages", () => {
    const rows = flattenPages({
      pages: [
        { threads: [makeThread("a", { isPinned: true }), makeThread("b")], raw: 2 },
        { threads: [makeThread("b"), makeThread("c")], raw: 2 },
      ],
      pageParams: [0, 2],
    });
    expect(rows.map((r) => [r.id, r.rank])).toEqual([["a", 0], ["b", 1], ["c", 2]]);
    expect(rows[0]!.listOrder).toBe(listOrderOf(0, true));
    expect(rows[0]!.listOrder).toBeLessThan(rows[1]!.listOrder);
  });

  it("keys threads by account and id, so equal ids in two accounts stay apart", () => {
    const rows = flattenPages(page(makeThread("t1"), makeThread("t1", { accountId: "acct-2" })));
    expect(rows).toHaveLength(2);
  });
});

describe("list collections fed by queries", () => {
  it("shows a cached result as soon as the list opens", () => {
    const list = seedThreadList([makeThread("t1"), makeThread("t2")]);
    expect(list.rows().map((t) => t.id)).toEqual(["t1", "t2"]);
  });

  it("follows refetched results: new rows in, changed rows updated, gone rows out", () => {
    const list = seedThreadList([makeThread("t1"), makeThread("t2"), makeThread("t3")]);
    const stop = installThreadViewFeed(list.client);
    const before = list.rows();

    list.client.setQueryData(list.key, page(makeThread("t0"), makeThread("t1"), makeThread("t2", { isRead: true })));

    const after = list.rows();
    expect(after.map((t) => t.id)).toEqual(["t0", "t1", "t2"]);
    expect(list.row("t2")?.isRead).toBe(true);
    expect(isThreadListed(threadKey("acct-1", "t3"))).toBe(false);
    // t1 moved down a place, so it is a new row object; nothing re-renders for rows that did not change.
    const again = list.rows();
    expect(again[0]).toBe(after[0]);
    expect(before).not.toBe(after);
    stop();
  });

  it("filters by read state live: a row marked read leaves an Unread list at once", async () => {
    const view: ThreadViewKey = { ...INBOX_VIEW, readFilter: "unread" };
    const list = seedThreadList([makeThread("t1"), makeThread("t2")], view);
    const save = deferred();
    const done = runThreadChange({ keys: [threadKey("acct-1", "t1")], update: (d) => { d.isRead = true; } }, () => save.promise);
    expect(list.rows().map((t) => t.id)).toEqual(["t2"]);
    save.resolve();
    await done;
    expect(list.rows().map((t) => t.id)).toEqual(["t2"]);
  });

  it("orders by pin: pinning moves a row to the top, unpinning puts it back", () => {
    const list = seedThreadList([makeThread("t1"), makeThread("t2"), makeThread("t3")]);
    const pin = (id: string, on: boolean) =>
      applyThreadChange({
        keys: [threadKey("acct-1", id)],
        update: (d) => {
          d.isPinned = on;
          d.listOrder = listOrderOf(d.rank, on);
        },
      });
    pin("t3", true);
    expect(list.rows().map((t) => t.id)).toEqual(["t3", "t1", "t2"]);
    pin("t3", false);
    expect(list.rows().map((t) => t.id)).toEqual(["t1", "t2", "t3"]);
  });

  it("drops the oldest released lists beyond the warm few", () => {
    const client = createTestQueryClient();
    const entries = [0, 1, 2, 3, 4, 5].map((n) => {
      const view: ThreadViewKey = { ...INBOX_VIEW, labelId: `L${n}` };
      const key = queryKeys.threads.list(view);
      client.setQueryData(key, page(makeThread(`t${n}`)));
      return acquireThreadView(client, key, view);
    });
    entries.forEach(releaseThreadView);
    // Six released, four kept warm: the two oldest are gone.
    expect(isThreadListed(threadKey("acct-1", "t0"))).toBe(false);
    expect(isThreadListed(threadKey("acct-1", "t1"))).toBe(false);
    expect(isThreadListed(threadKey("acct-1", "t2"))).toBe(true);
    expect(isThreadListed(threadKey("acct-1", "t5"))).toBe(true);
  });
});

describe("runThreadChange", () => {
  it("applies the change at once and keeps it once the save succeeds", async () => {
    const list = seedThreadList([makeThread("t1")]);
    const save = deferred<string>();
    const done = runThreadChange({ keys: [threadKey("acct-1", "t1")], update: (d) => { d.isStarred = true; } }, () => save.promise);
    expect(list.row("t1")?.isStarred).toBe(true);
    expect(list.row("t1")?.$hasPendingWrites).toBe(true);
    save.resolve("ok");
    await expect(done).resolves.toBe("ok");
    expect(list.row("t1")?.isStarred).toBe(true);
    expect(list.row("t1")?.$hasPendingWrites).toBe(false);
  });

  it("rolls the rows back when the save throws", async () => {
    const list = seedThreadList([makeThread("t1"), makeThread("t2")]);
    const done = runThreadChange({ keys: [threadKey("acct-1", "t1")], remove: true }, () => Promise.reject(new Error("nope")));
    expect(list.rows().map((t) => t.id)).toEqual(["t2"]);
    await expect(done).rejects.toThrow("nope");
    expect(list.rows().map((t) => t.id)).toEqual(["t1", "t2"]);
  });

  it("rolls back and returns the result when it reports failure without throwing", async () => {
    const list = seedThreadList([makeThread("t1")]);
    const result = await runThreadChange(
      { keys: [threadKey("acct-1", "t1")], update: (d) => { d.isRead = true; } },
      async () => ({ success: false }),
      { isFailure: (r) => !r.success },
    );
    expect(result).toEqual({ success: false });
    expect(list.row("t1")?.isRead).toBe(false);
  });

  it("changes every cached list that holds the thread", async () => {
    const client = createTestQueryClient();
    const inbox = seedThreadList([makeThread("t1")], INBOX_VIEW, client);
    const all = seedThreadList([makeThread("t1"), makeThread("t9")], { ...INBOX_VIEW, labelId: "" }, client);
    await runThreadChange({ keys: [threadKey("acct-1", "t1")], update: (d) => { d.isRead = true; } }, async () => undefined);
    expect(inbox.row("t1")?.isRead).toBe(true);
    expect(all.row("t1")?.isRead).toBe(true);
  });

  it("still saves a thread no list holds", async () => {
    const persist = vi.fn(async () => "saved");
    await expect(runThreadChange({ keys: [threadKey("acct-1", "nowhere")], remove: true }, persist)).resolves.toBe("saved");
    expect(persist).toHaveBeenCalledOnce();
  });

  it("still saves when the rows already match, and reverts on failure", async () => {
    const list = seedThreadList([makeThread("t1", { isRead: true })]);
    const persist = vi.fn(async () => ({ success: false }));
    await runThreadChange({ keys: [threadKey("acct-1", "t1")], update: (d) => { d.isRead = true; } }, persist, {
      isFailure: (r) => !r.success,
      revert: { keys: [threadKey("acct-1", "t1")], update: (d) => { d.isRead = false; } },
    });
    expect(persist).toHaveBeenCalledOnce();
    expect(list.row("t1")?.isRead).toBe(false);
  });

  it("holds a refetch that lands mid-save until the save settles", async () => {
    const list = seedThreadList([makeThread("t1"), makeThread("t2")]);
    const stop = installThreadViewFeed(list.client);
    const save = deferred();
    const done = runThreadChange({ keys: [threadKey("acct-1", "t1")], remove: true }, () => save.promise);
    // The mail store already reflects the archive.
    list.client.setQueryData(list.key, page(makeThread("t2", { subject: "new" })));
    expect(list.rows().map((t) => t.id)).toEqual(["t2"]);
    save.resolve();
    await done;
    expect(list.rows().map((t) => [t.id, t.subject])).toEqual([["t2", "new"]]);
    stop();
  });
});
