import { buildStream, bundleSenders } from "./inboxStream";
import type { Thread } from "@/stores/threadStore";

const now = new Date(2026, 5, 15, 12).getTime();
const HOUR = 3_600_000;

function thread(id: string, over: Partial<Thread> = {}): Thread {
  return {
    id,
    accountId: "a",
    subject: id,
    snippet: null,
    lastMessageAt: now - HOUR,
    messageCount: 1,
    isRead: true,
    isStarred: false,
    isPinned: false,
    isMuted: false,
    hasAttachments: false,
    labelIds: [],
    fromName: id,
    fromAddress: `${id}@x.com`,
    ...over,
  };
}

describe("buildStream", () => {
  it("splits into dated sections with pinned first", () => {
    const sections = buildStream(
      [thread("p", { isPinned: true, lastMessageAt: now - 90 * 24 * HOUR }), thread("a"), thread("b", { lastMessageAt: now - 30 * HOUR })],
      null,
      now,
    );
    expect(sections.map((s) => s.title)).toEqual(["Pinned", "Today", "Yesterday"]);
  });

  it("collapses low-priority categories into one bundle per section", () => {
    const cats: Record<string, string> = { a: "Promotions", c: "Promotions", d: "Primary" };
    const sections = buildStream(
      [thread("a", { isRead: false }), thread("b"), thread("c"), thread("d")],
      (id) => cats[id],
      now,
    );
    const items = sections[0]!.items;
    expect(items.map((i) => (i.kind === "bundle" ? `bundle:${i.threads.length}` : i.thread.id))).toEqual([
      "bundle:2",
      "b",
      "d",
    ]);
    expect(items[0]).toMatchObject({ category: "Promotions", unreadCount: 1 });
    expect(sections[0]!.threads).toHaveLength(4);
  });

  it("never bundles a pinned thread", () => {
    const sections = buildStream([thread("a", { isPinned: true })], () => "Promotions", now);
    expect(sections[0]!.items[0]!.kind).toBe("thread");
  });
});

describe("bundleSenders", () => {
  it("lists distinct senders", () => {
    expect(bundleSenders([thread("Ada"), thread("Ada"), thread("Shop")])).toBe("Ada, Shop");
  });
});

describe("buildStream options", () => {
  const t = (id: string, over: Partial<Thread> = {}): Thread => ({
    id,
    accountId: "a",
    subject: id,
    snippet: null,
    lastMessageAt: Date.now(),
    messageCount: 1,
    isRead: true,
    isStarred: false,
    isPinned: false,
    isMuted: false,
    hasAttachments: false,
    labelIds: [],
    fromName: null,
    fromAddress: `${id}@x.com`,
    ...over,
  });

  it("splits into New for you and Previously seen, new first", () => {
    const sections = buildStream([t("read"), t("unread", { isRead: false })], null, Date.now(), { seenSplit: true });
    expect(sections.map((s) => [s.key, s.threads.map((x) => x.id)])).toEqual([
      ["new", ["unread"]],
      ["seen", ["read"]],
    ]);
  });

  it("collapses a bundled sender into one row", () => {
    const sections = buildStream(
      [t("a1", { fromAddress: "News@Shop.com", isRead: false }), t("b"), t("a2", { fromAddress: "news@shop.com" })],
      null,
      Date.now(),
      { bundledSenders: new Set(["news@shop.com"]) },
    );
    const items = sections[0]!.items;
    expect(items.map((i) => i.kind)).toEqual(["senderBundle", "thread"]);
    expect(items[0]).toMatchObject({ email: "news@shop.com", unreadCount: 1 });
  });
});
