import { clearReplyLater, renameThread } from "./threadExtrasActions";
import { useThreadStore, type Thread } from "@/stores/threadStore";

const patchThreadExtras = vi.fn().mockResolvedValue(undefined);
const getThreadExtras = vi.fn();
vi.mock("./db/threadExtras", () => ({
  patchThreadExtras: (...args: unknown[]) => patchThreadExtras(...args),
  getThreadExtras: (...args: unknown[]) => getThreadExtras(...args),
  getMergedChildIds: vi.fn().mockResolvedValue([]),
}));
vi.mock("./db/connection", () => ({ getDb: vi.fn() }));

const thread: Thread = {
  id: "t1",
  accountId: "a",
  subject: "Original",
  snippet: null,
  lastMessageAt: 1,
  messageCount: 1,
  isRead: true,
  isStarred: false,
  isPinned: false,
  isMuted: false,
  hasAttachments: false,
  labelIds: [],
  fromName: null,
  fromAddress: null,
  pile: "reply_later",
};

beforeEach(() => {
  patchThreadExtras.mockClear();
  useThreadStore.getState().setThreads([thread]);
});

describe("clearReplyLater", () => {
  it("takes a replied thread off the Reply Later pile", async () => {
    getThreadExtras.mockResolvedValue({ pile: "reply_later" });
    await clearReplyLater("a", "t1");
    expect(patchThreadExtras).toHaveBeenCalledWith("a", "t1", { pile: null, pile_at: null });
    expect(useThreadStore.getState().threadMap.get("t1")?.pile).toBeNull();
  });

  it("clears the pile on the thread a replied thread is merged into", async () => {
    getThreadExtras.mockImplementation(async (_account: string, id: string) =>
      id === "child" ? { pile: null, merged_into: "t1" } : { pile: "reply_later" },
    );
    await clearReplyLater("a", "child");
    expect(patchThreadExtras).toHaveBeenCalledWith("a", "t1", { pile: null, pile_at: null });
  });

  it("leaves a set-aside thread alone", async () => {
    getThreadExtras.mockResolvedValue({ pile: "set_aside" });
    await clearReplyLater("a", "t1");
    expect(patchThreadExtras).not.toHaveBeenCalled();
  });
});

describe("renameThread", () => {
  it("stores a new title and clears it when set back to the subject", async () => {
    await renameThread(thread, "  Mine  ");
    expect(patchThreadExtras).toHaveBeenLastCalledWith("a", "t1", { subject_override: "Mine" });
    await renameThread(thread, "Original");
    expect(patchThreadExtras).toHaveBeenLastCalledWith("a", "t1", { subject_override: null });
  });
});
