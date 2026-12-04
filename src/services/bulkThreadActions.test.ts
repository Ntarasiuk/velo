import { runBulkThreadAction } from "./bulkThreadActions";
import { useThreadStore, type Thread } from "@/stores/threadStore";
import { resetPacingLanes } from "./gmailPacing";

const ok = { success: true };
const archiveThread = vi.fn(async () => ok);
const trashThread = vi.fn(async () => ok);
const markThreadRead = vi.fn(async () => ok);
const spamThread = vi.fn(async () => ok);
const permanentDeleteThread = vi.fn(async () => ok);
vi.mock("./emailActions", () => ({
  archiveThread: (...a: unknown[]) => archiveThread(...(a as [])),
  trashThread: (...a: unknown[]) => trashThread(...(a as [])),
  markThreadRead: (...a: unknown[]) => markThreadRead(...(a as [])),
  spamThread: (...a: unknown[]) => spamThread(...(a as [])),
  permanentDeleteThread: (...a: unknown[]) => permanentDeleteThread(...(a as [])),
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
    const failed = await runBulkThreadAction(useThreadStore.getState().threads, "markUnread", false);
    expect(failed).toBe(1);
    expect(markThreadRead).toHaveBeenCalledWith("a", "t1", [], false);
    expect(useThreadStore.getState().threads).toHaveLength(3);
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
});
