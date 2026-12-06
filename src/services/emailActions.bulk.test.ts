import type { BatchCall, BatchPart } from "@/services/gmail/batch";

// The behaviour log has its own tests; here it would use up the database mocks.
vi.mock("@/services/signals", async (original) => ({
  ...(await original<typeof import("@/services/signals")>()),
  recordSignal: vi.fn(),
}));
vi.mock("@/stores/uiStore", () => ({ useUIStore: { getState: vi.fn(() => ({ isOnline: true })) } }));
vi.mock("@/router/navigate", () => ({ navigateToThread: vi.fn(), getSelectedThreadId: vi.fn(() => null) }));
vi.mock("@/services/email/providerFactory", () => ({ getEmailProvider: vi.fn() }));
vi.mock("@/services/db/pendingOperations", () => ({ enqueuePendingOperation: vi.fn(async () => "op") }));

const execute = vi.fn(async (_sql: string, _params?: unknown[]) => ({ rowsAffected: 1 }));
const select = vi.fn(async (_sql: string, _params?: unknown[]): Promise<unknown[]> => []);
vi.mock("@/services/db/connection", () => ({ getDb: async () => ({ execute, select }) }));

const messageIds = new Map<string, string[]>();
vi.mock("@/services/db/messages", () => ({
  getMessageIdsForThreads: vi.fn(async (_a: string, ids: string[]) => new Map(ids.filter((id) => messageIds.has(id)).map((id) => [id, messageIds.get(id)!]))),
}));

const batchModifyMessages = vi.fn(async (_ids: string[], _add: string[], _remove: string[]) => {});
const batch = vi.fn(async (calls: BatchCall[]): Promise<BatchPart[]> => calls.map(() => ({ status: 200, headers: {}, body: {}, text: "" })));
vi.mock("@/services/gmail/tokenManager", () => ({ getGmailClient: async () => ({ batchModifyMessages, batch }) }));

import { useUIStore } from "@/stores/uiStore";
import { enqueuePendingOperation } from "@/services/db/pendingOperations";
import { executeBulkGmailAction } from "./emailActions";
import { makeThread, seedThreadList } from "@/test/threadViews";
import { resetThreadViews } from "@/services/threads/threadCollections";

const A = "acct-1";

describe("executeBulkGmailAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    messageIds.clear();
    vi.mocked(useUIStore.getState).mockReturnValue({ isOnline: true } as never);
  });
  afterEach(() => resetThreadViews());

  it("marks 4,300 conversations read in a handful of batchModify calls, reporting progress per call", async () => {
    const ids = Array.from({ length: 4300 }, (_, i) => `t${i}`);
    // Most threads have one message, every tenth has three: 5,160 messages.
    for (const [i, id] of ids.entries()) messageIds.set(id, i % 10 === 0 ? [`${id}a`, `${id}b`, `${id}c`] : [`${id}a`]);
    const progress = vi.fn();

    const failed = await executeBulkGmailAction(A, ids, { type: "markRead", read: true }, progress);

    expect(failed).toEqual([]);
    expect(batch).not.toHaveBeenCalled();
    expect(batchModifyMessages).toHaveBeenCalledTimes(6);
    const sent = batchModifyMessages.mock.calls.flatMap((c) => c[0]);
    expect(sent).toHaveLength(5160);
    expect(batchModifyMessages.mock.calls.every((c) => c[0].length <= 1000)).toBe(true);
    expect(batchModifyMessages.mock.calls[0]!.slice(1)).toEqual([[], ["UNREAD"]]);
    expect(progress).toHaveBeenCalledTimes(6);
    expect(progress).toHaveBeenLastCalledWith(4300, 4300);
    // Local DB: one UPDATE per 400 threads, not one per thread.
    expect(execute.mock.calls.filter((c) => c[0].startsWith("UPDATE threads SET is_read = 1")).length).toBeLessThan(20);
  });

  it("archives with rows leaving at once and only the failed thread coming back", async () => {
    const list = seedThreadList([makeThread("t1"), makeThread("t2"), makeThread("t3")]);
    for (const id of ["t1", "t2", "t3"]) messageIds.set(id, [`${id}m`]);
    // Gmail refuses the batch (a stale id); per-thread fallback fails only t2.
    batchModifyMessages.mockRejectedValueOnce(new Error("Gmail API error: 400 Invalid id value"));
    batch.mockImplementationOnce(async (calls) =>
      calls.map((c) => ({ status: c.path.includes("t2") ? 404 : 200, headers: {}, body: {}, text: "Not Found" })),
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    const running = executeBulkGmailAction(A, ["t1", "t2", "t3"], { type: "archive" });
    expect(list.rows()).toHaveLength(0);
    const failed = await running;

    expect(failed).toEqual(["t2"]);
    expect(batch.mock.calls[0]![0].map((c) => `${c.method} ${c.path}`)).toEqual([
      "POST /threads/t1/modify",
      "POST /threads/t2/modify",
      "POST /threads/t3/modify",
    ]);
    expect(batch.mock.calls[0]![0][0]!.body).toEqual({ removeLabelIds: ["INBOX"] });
    expect(list.rows().map((r) => r.id)).toEqual(["t2"]);
    warn.mockRestore();
    error.mockRestore();
  });

  it("changes threads with no stored messages through batched threads.modify", async () => {
    messageIds.set("known", ["k1"]);
    await executeBulkGmailAction(A, ["known", "old1", "old2"], { type: "trash" });
    expect(batchModifyMessages).toHaveBeenCalledWith(["k1"], ["TRASH"], ["INBOX"]);
    expect(batch.mock.calls[0]![0].map((c) => c.path)).toEqual(["/threads/old1/modify", "/threads/old2/modify"]);
    expect(batch.mock.calls[0]![0][0]!.body).toEqual({ addLabelIds: ["TRASH"], removeLabelIds: ["INBOX"] });
  });

  it("queues one operation per thread when offline", async () => {
    vi.mocked(useUIStore.getState).mockReturnValue({ isOnline: false } as never);
    messageIds.set("t1", ["m1"]);
    const failed = await executeBulkGmailAction(A, ["t1", "t2"], { type: "addLabel", labelId: "Label_9" });
    expect(failed).toEqual([]);
    expect(batchModifyMessages).not.toHaveBeenCalled();
    expect(vi.mocked(enqueuePendingOperation).mock.calls).toEqual([
      [A, "addLabel", "t1", { threadId: "t1", labelId: "Label_9" }],
      [A, "addLabel", "t2", { threadId: "t2", labelId: "Label_9" }],
    ]);
  });

  it("queues instead of failing when Gmail is unavailable", async () => {
    messageIds.set("t1", ["m1"]);
    batchModifyMessages.mockRejectedValueOnce(new Error("Gmail API error: 503 Backend Error"));
    const failed = await executeBulkGmailAction(A, ["t1"], { type: "star", starred: true });
    expect(failed).toEqual([]);
    expect(vi.mocked(enqueuePendingOperation)).toHaveBeenCalledWith(A, "star", "t1", { threadId: "t1", messageIds: [], starred: true });
  });

  it("takes merged threads along with their parent", async () => {
    select.mockImplementation(async (sql: string) =>
      sql.includes("thread_extras") ? [{ thread_id: "child", merged_into: "parent" }] : [],
    );
    messageIds.set("parent", ["p1"]);
    messageIds.set("child", ["c1", "c2"]);
    const progress = vi.fn();
    await executeBulkGmailAction(A, ["parent"], { type: "spam", isSpam: true }, progress);
    expect(batchModifyMessages).toHaveBeenCalledWith(["p1", "c1", "c2"], ["SPAM"], ["INBOX"]);
    expect(progress).toHaveBeenLastCalledWith(1, 1);
    select.mockReset().mockResolvedValue([]);
  });

  it("rolls a read change back only for threads that failed, when rows already showed it", async () => {
    const list = seedThreadList([makeThread("t1", { isRead: true }), makeThread("t2", { isRead: true })]);
    batch.mockImplementationOnce(async (calls) =>
      calls.map((c) => ({ status: c.path.includes("t1") ? 400 : 200, headers: {}, body: {}, text: "bad" })),
    );
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = await executeBulkGmailAction(A, ["t1", "t2"], { type: "markRead", read: true });
    expect(failed).toEqual(["t1"]);
    expect(list.row("t1")!.isRead).toBe(false);
    expect(list.row("t2")!.isRead).toBe(true);
    error.mockRestore();
  });

  it("deletes forever through batched threads.delete, 50 per request, treating 404 as done", async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `d${i}`);
    batch.mockImplementation(async (calls) => calls.map((c) => ({ status: c.path.endsWith("/d5") ? 404 : 204, headers: {}, body: undefined, text: "" })));
    const progress = vi.fn();
    const failed = await executeBulkGmailAction(A, ids, { type: "permanentDelete" }, progress);
    expect(failed).toEqual([]);
    expect(batchModifyMessages).not.toHaveBeenCalled();
    expect(batch.mock.calls.map((c) => c[0].length)).toEqual([50, 50, 20]);
    expect(batch.mock.calls[0]![0][0]).toEqual({ method: "DELETE", path: "/threads/d0" });
    expect(progress.mock.calls.map((c) => c[0])).toEqual([50, 100, 120]);
    expect(execute.mock.calls.some((c) => c[0].startsWith("DELETE FROM threads WHERE account_id = $1 AND id IN"))).toBe(true);
    batch.mockReset().mockImplementation(async (calls) => calls.map(() => ({ status: 200, headers: {}, body: {}, text: "" })));
  });
});
