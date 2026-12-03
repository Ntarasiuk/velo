import { actOnSender, getLocalThreadsFromSender } from "./senderMail";

const select = vi.fn();
vi.mock("./db/connection", () => ({ getDb: async () => ({ select }) }));
vi.mock("./db/accounts", () => ({
  getAllAccounts: async () => [
    { id: "g", email: "me@gmail.com", is_active: 1, provider: "gmail_api" },
    { id: "i", email: "me@imap.com", is_active: 1, provider: "imap" },
  ],
}));
const listThreads = vi.fn();
const modifyThread = vi.fn(async () => ({}));
vi.mock("./gmail/tokenManager", () => ({ getGmailClient: async () => ({ listThreads, modifyThread }) }));
const archiveThread = vi.fn(async () => ({ success: true }));
const trashThread = vi.fn(async () => ({ success: true }));
const markThreadRead = vi.fn(async () => ({ success: true }));
vi.mock("./emailActions", () => ({
  archiveThread: (...a: unknown[]) => archiveThread(...(a as [])),
  trashThread: (...a: unknown[]) => trashThread(...(a as [])),
  markThreadRead: (...a: unknown[]) => markThreadRead(...(a as [])),
}));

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
    expect(listThreads).toHaveBeenCalledWith(expect.objectContaining({ q: "from:shop@store.com in:inbox" }));
    expect(archiveThread.mock.calls.map((c) => (c as unknown[])[1]).sort()).toEqual(["t1", "t3"]);
    expect(modifyThread).toHaveBeenCalledTimes(1);
    expect(modifyThread).toHaveBeenCalledWith("old1", undefined, ["INBOX"]);
    expect(result).toEqual({ done: 3, failed: 0, localOnlyAccounts: ["me@imap.com"] });
  });

  it("marks only unread threads as read", async () => {
    listThreads.mockResolvedValue({ threads: [] });
    const result = await actOnSender("shop@store.com", "markRead");
    expect(markThreadRead).toHaveBeenCalledTimes(1);
    expect(result.done).toBe(1);
  });

  it("trashes everything and reports failures", async () => {
    trashThread.mockResolvedValueOnce({ success: false });
    const progress = vi.fn();
    const result = await actOnSender("shop@store.com", "trash", progress);
    expect(trashThread).toHaveBeenCalledTimes(3);
    expect(modifyThread).toHaveBeenCalledWith("old1", ["TRASH"], ["INBOX"]);
    expect(result).toMatchObject({ done: 3, failed: 1 });
    expect(progress).toHaveBeenLastCalledWith(4, 4);
  });

  it("falls back to local mail when the server search fails", async () => {
    listThreads.mockRejectedValue(new Error("offline"));
    const result = await actOnSender("shop@store.com", "archive");
    expect(result.localOnlyAccounts).toEqual(["me@gmail.com", "me@imap.com"]);
    expect(result.done).toBe(2);
  });
});
