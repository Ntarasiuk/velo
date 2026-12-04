import { foldMerged } from "./threadMapper";
import { extrasKey, type DbThreadExtras } from "./db/threadExtras";
import type { Thread } from "@/stores/threadStore";

vi.mock("./db/connection", () => ({ getDb: vi.fn() }));

function thread(id: string, over: Partial<Thread> = {}): Thread {
  return {
    id,
    accountId: "a",
    subject: id,
    snippet: null,
    lastMessageAt: 100,
    messageCount: 1,
    isRead: true,
    isStarred: false,
    isPinned: false,
    isMuted: false,
    hasAttachments: false,
    labelIds: [],
    fromName: null,
    fromAddress: null,
    ...over,
  };
}

function merged(child: string, parent: string): [string, DbThreadExtras] {
  return [
    extrasKey("a", child),
    {
      account_id: "a",
      thread_id: child,
      subject_override: null,
      sticky_note: null,
      notify: 0,
      pile: null,
      pile_at: null,
      stage_id: null,
      merged_into: parent,
    },
  ];
}

describe("foldMerged", () => {
  it("hides a merged thread and shows its state on the target", () => {
    const out = foldMerged(
      [thread("child", { lastMessageAt: 300, isRead: false, messageCount: 2 }), thread("other", { lastMessageAt: 200 }), thread("parent")],
      new Map([merged("child", "parent")]),
      new Map(),
    );
    expect(out.map((t) => t.id)).toEqual(["parent", "other"]);
    expect(out[0]).toMatchObject({ lastMessageAt: 300, isRead: false, messageCount: 3, mergedCount: 1 });
  });

  it("brings in a target that was not loaded", () => {
    const out = foldMerged(
      [thread("child", { lastMessageAt: 300 })],
      new Map([merged("child", "parent")]),
      new Map([[extrasKey("a", "parent"), thread("parent", { lastMessageAt: 50 })]]),
    );
    expect(out.map((t) => t.id)).toEqual(["parent"]);
    expect(out[0]!.lastMessageAt).toBe(300);
  });

  it("leaves unmerged lists untouched and in order", () => {
    const list = [thread("x", { lastMessageAt: 1 }), thread("y", { lastMessageAt: 9 })];
    expect(foldMerged(list, new Map(), new Map()).map((t) => t.id)).toEqual(["x", "y"]);
  });
});
