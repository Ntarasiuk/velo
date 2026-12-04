import { actOnSender, getLocalThreadsFromSender } from "./senderMail";

const select = vi.fn();
vi.mock("./db/connection", () => ({ getDb: async () => ({ select }) }));
vi.mock("./db/accounts", () => ({
  getAllAccounts: async () => [
    { id: "g", email: "me@gmail.com", is_active: 1, provider: "gmail_api" },
    { id: "i", email: "me@imap.com", is_active: 1, provider: "imap" },
  ],
}));
import type { BatchCall, BatchPart } from "./gmail/batch";

const listThreads = vi.fn();
const batch = vi.fn(async (calls: BatchCall[]): Promise<BatchPart[]> => calls.map(() => ({ status: 200, headers: {}, body: {}, text: "" })));
vi.mock("./gmail/tokenManager", () => ({ getGmailClient: async () => ({ listThreads, batch }) }));
/** Synced threads go through the bulk action; fails the ids in `failIds`. */
let failIds = new Set<string>();
const runBulkThreadAction = vi.fn(
  async (threads: { id: string }[], _action: string, _remove: boolean, onProgress?: (d: number, t: number) => void) => {
    onProgress?.(threads.length, threads.length);
    return threads.filter((t) => failIds.has(t.id)).length;
  },
);
vi.mock("./bulkThreadActions", () => ({
  runBulkThreadAction: (...a: Parameters<typeof runBulkThreadAction>) => runBulkThreadAction(...a),
}));
const localIds = () => (runBulkThreadAction.mock.calls[0]![0] as { id: string; accountId: string }[]).map((t) => t.id).sort();

const row = (id: string, account: string, labels: string, isRead = 1) => ({
  id,
  account_id: account,
  subject: id,
  snippet: null,
  last_message_at: 1,
  is_read: isRead,
  labels,
});

describe("sender mail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    select.mockResolvedValue([row("t1", "g", "INBOX", 0), row("t2", "g", "Label_1"), row("t3", "i", "INBOX")]);
    listThreads.mockResolvedValue({ threads: [{ id: "t1" }, { id: "old1" }] });
  });

  it("reads local threads with their inbox and read state", async () => {
    const threads = await getLocalThreadsFromSender("Shop@Store.com");
    expect(threads.map((t) => [t.id, t.inInbox, t.isRead])).toEqual([
      ["t1", true, false],
      ["t2", false, true],
      ["t3", true, true],
    ]);
    expect(select.mock.calls[0]![1]).toEqual(["Shop@Store.com"]);
  });

  it("archives inbox threads locally and unsynced ones on the server", async () => {
    const result = await actOnSender("shop@store.com", "archive");
    expect(listThreads).toHaveBeenCalledWith(expect.objectContaining({ q: "from:shop@store.com in:inbox", fields: "threads/id,nextPageToken" }));
    expect(localIds()).toEqual(["t1", "t3"]);
    expect(runBulkThreadAction.mock.calls[0]![1]).toBe("archive");
    expect(batch).toHaveBeenCalledTimes(1);
    expect(batch.mock.calls[0]![0]).toEqual([{ method: "POST", path: "/threads/old1/modify", body: { removeLabelIds: ["INBOX"] } }]);
    expect(result).toEqual({ done: 3, failed: 0, localOnlyAccounts: ["me@imap.com"] });
  });

  it("marks only unread threads as read", async () => {
    listThreads.mockResolvedValue({ threads: [] });
    const result = await actOnSender("shop@store.com", "markRead");
    expect(localIds()).toEqual(["t1"]);
    expect(batch).not.toHaveBeenCalled();
    expect(result.done).toBe(1);
  });

  it("trashes everything and reports failures", async () => {
    failIds = new Set(["t2"]);
    batch.mockImplementationOnce(async (calls) => calls.map(() => ({ status: 404, headers: {}, body: undefined, text: "gone" })));
    const progress = vi.fn();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await actOnSender("shop@store.com", "trash", progress);
    error.mockRestore();
    failIds = new Set();
    expect(localIds()).toEqual(["t1", "t2", "t3"]);
    expect(batch.mock.calls[0]![0][0]!.body).toEqual({ addLabelIds: ["TRASH"], removeLabelIds: ["INBOX"] });
    expect(result).toMatchObject({ done: 2, failed: 2 });
    expect(progress).toHaveBeenLastCalledWith(4, 4);
  });

  it("falls back to local mail when the server search fails", async () => {
    listThreads.mockRejectedValue(new Error("offline"));
    const result = await actOnSender("shop@store.com", "archive");
    expect(result.localOnlyAccounts).toEqual(["me@gmail.com", "me@imap.com"]);
    expect(result.done).toBe(2);
  });
});
