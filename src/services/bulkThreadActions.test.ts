import { runBulkThreadAction } from "./bulkThreadActions";
import { useThreadStore, type Thread } from "@/stores/threadStore";
import { resetPacingLanes } from "./gmailPacing";

const ok = { success: true };
const archiveThread = vi.fn(async () => ok);
const trashThread = vi.fn(async () => ok);
const markThreadRead = vi.fn(async () => ok);
const spamThread = vi.fn(async () => ok);
const permanentDeleteThread = vi.fn(async () => ok);
const starThread = vi.fn(async () => ok);
const addThreadLabel = vi.fn(async () => ok);
const executeBulkGmailAction = vi.fn(
  async (_accountId: string, _ids: string[], _action: unknown, onProgress?: (d: number, t: number) => void): Promise<string[]> => {
    onProgress?.(_ids.length, _ids.length);
    return [];
  },
);
vi.mock("./emailActions", () => ({
  archiveThread: (...a: unknown[]) => archiveThread(...(a as [])),
  trashThread: (...a: unknown[]) => trashThread(...(a as [])),
  markThreadRead: (...a: unknown[]) => markThreadRead(...(a as [])),
  spamThread: (...a: unknown[]) => spamThread(...(a as [])),
  permanentDeleteThread: (...a: unknown[]) => permanentDeleteThread(...(a as [])),
  starThread: (...a: unknown[]) => starThread(...(a as [])),
  addThreadLabel: (...a: unknown[]) => addThreadLabel(...(a as [])),
  removeThreadLabel: vi.fn(async () => ok),
  executeBulkGmailAction: (...a: Parameters<typeof executeBulkGmailAction>) => executeBulkGmailAction(...a),
}));
// Accounts "a" and "b" are IMAP (thread by thread); "g" and "h" use the Gmail API (batched).
vi.mock("./db/accounts", () => ({
  getAccount: async (id: string) => ({ id, provider: id === "g" || id === "h" ? "gmail_api" : "imap" }),
}));
const deleteThread = vi.fn(async () => {});
vi.mock("./db/threads", () => ({ deleteThread: (...a: unknown[]) => deleteThread(...(a as [])) }));
vi.mock("./db/messages", () => ({ getMessagesForThread: vi.fn() }));

const thread = (id: string, accountId: string): Thread => ({
  id,
  accountId,
  subject: id,
  snippet: null,
  lastMessageAt: 0,
  messageCount: 1,
  isRead: false,
  isStarred: false,
  isPinned: false,
  isMuted: false,
  hasAttachments: false,
  labelIds: ["INBOX"],
  fromName: null,
  fromAddress: null,
});

describe("runBulkThreadAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPacingLanes();
    useThreadStore.getState().setThreads([thread("t1", "a"), thread("t2", "b"), thread("t3", "a")]);
  });

  it("acts on each thread with its own account and removes them from the list", async () => {
    const failed = await runBulkThreadAction(useThreadStore.getState().threads, "archive", true);
    expect(failed).toBe(0);
    // Accounts run in parallel lanes, so only the set of calls is fixed.
    expect(archiveThread.mock.calls.map((c) => (c as unknown[]).slice(0, 2)).sort()).toEqual([
      ["a", "t1"],
      ["a", "t3"],
      ["b", "t2"],
    ]);
    expect(useThreadStore.getState().threads).toHaveLength(0);
  });

  it("keeps rows for read-state changes and counts failures", async () => {
    markThreadRead.mockResolvedValueOnce({ success: false });
    const read = useThreadStore.getState().threads.map((t) => ({ ...t, isRead: true }));
    const failed = await runBulkThreadAction(read, "markUnread", false);
    expect(failed).toBe(1);
    expect(markThreadRead).toHaveBeenCalledWith("a", "t1", [], false);
    expect(useThreadStore.getState().threads).toHaveLength(3);
  });

  it("skips threads already in the target state", async () => {
    const [t1, t2, t3] = useThreadStore.getState().threads;
    await runBulkThreadAction([{ ...t1!, isRead: true }, t2!, { id: "bare", accountId: "a" } as Thread], "markRead", false);
    expect(markThreadRead.mock.calls.map((c) => (c as unknown[])[1]).sort()).toEqual(["bare", "t2"]);
    await runBulkThreadAction([{ ...t3!, isStarred: true }], "star", false);
    expect(starThread).not.toHaveBeenCalled();
  });

  it("deletes forever from the server and the local store", async () => {
    await runBulkThreadAction([thread("t9", "b")], "deleteForever", true);
    expect(permanentDeleteThread).toHaveBeenCalledWith("b", "t9", []);
    expect(deleteThread).toHaveBeenCalledWith("b", "t9");
  });

  it("selects across accounts", () => {
    useThreadStore.getState().toggleThreadSelection("t1");
    useThreadStore.getState().toggleThreadSelection("t2");
    expect([...useThreadStore.getState().selectedThreadIds]).toEqual(["t1", "t2"]);
    useThreadStore.getState().selectAll();
    expect(useThreadStore.getState().selectedThreadIds.size).toBe(3);
  });

  it("reports progress for every thread and counts thrown errors as failures", async () => {
    archiveThread.mockRejectedValueOnce(new Error("Gmail API error: 404 Not Found"));
    const progress = vi.fn();
    const threads = Array.from({ length: 12 }, (_, i) => thread(`p${i}`, i % 2 ? "a" : "b"));
    const failed = await runBulkThreadAction(threads, "archive", false, progress);
    expect(failed).toBe(1);
    expect(archiveThread).toHaveBeenCalledTimes(12);
    expect(progress).toHaveBeenCalledTimes(12);
    expect(progress).toHaveBeenLastCalledWith(12, 12);
  });

  it("sends Gmail API accounts through batched label changes, one call set per account", async () => {
    const threads = [thread("g1", "g"), thread("g2", "g"), thread("h1", "h"), thread("i1", "a")];
    const progress = vi.fn();
    const failed = await runBulkThreadAction(threads, "markRead", false, progress);
    expect(failed).toBe(0);
    expect(executeBulkGmailAction.mock.calls.map((c) => [c[0], c[1], c[2]])).toEqual([
      ["g", ["g1", "g2"], { type: "markRead", read: true }],
      ["h", ["h1"], { type: "markRead", read: true }],
    ]);
    expect(markThreadRead).toHaveBeenCalledTimes(1);
    expect(markThreadRead).toHaveBeenCalledWith("a", "i1", [], true);
    expect(progress).toHaveBeenLastCalledWith(4, 4);
  });

  it("maps every label action and counts Gmail failures", async () => {
    executeBulkGmailAction.mockResolvedValueOnce(["g1"]);
    expect(await runBulkThreadAction([thread("g1", "g")], "addLabel", false, undefined, { labelId: "Label_1" })).toBe(1);
    await runBulkThreadAction([thread("g1", "g")], "notSpam", false);
    await runBulkThreadAction([{ ...thread("g1", "g"), isStarred: true }], "unstar", false);
    expect(executeBulkGmailAction.mock.calls.map((c) => c[2])).toEqual([
      { type: "addLabel", labelId: "Label_1" },
      { type: "spam", isSpam: false },
      { type: "star", starred: false },
    ]);
  });

  it("batches permanent delete on Gmail and keeps it thread by thread on IMAP", async () => {
    await runBulkThreadAction([thread("g1", "g"), thread("i1", "a")], "deleteForever", true);
    expect(executeBulkGmailAction.mock.calls.map((c) => [c[0], c[1], c[2]])).toEqual([["g", ["g1"], { type: "permanentDelete" }]]);
    expect(permanentDeleteThread).toHaveBeenCalledTimes(1);
    expect(permanentDeleteThread).toHaveBeenCalledWith("a", "i1", []);
  });
});
