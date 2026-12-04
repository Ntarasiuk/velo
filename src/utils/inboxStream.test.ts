import { buildStream, bundleSenders, ruleBundleRows, streamRows, type RuleBundle, type StreamRow } from "./inboxStream";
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

describe("streamRows", () => {
  const label = (r: StreamRow) =>
    r.kind === "thread"
      ? `${r.nested ? `nested-${r.nested}` : "thread"}:${r.thread.id}${r.first ? "^" : ""}${r.last ? "$" : ""}`
      : r.kind === "bundle"
        ? `bundle:${r.item.threads.length}${r.expanded ? "+" : ""}${r.first ? "^" : ""}${r.last ? "$" : ""}`
        : r.kind === "section"
          ? `section:${r.section.key}`
          : r.key;

  const sections = () =>
    buildStream(
      [thread("a", { isRead: false }), thread("b"), thread("c"), thread("y", { lastMessageAt: now - 30 * HOUR })],
      (id) => (id === "a" || id === "c" ? "Promotions" : undefined),
      now,
    );

  it("puts a header above each section and marks the card's ends", () => {
    expect(streamRows(sections(), new Set()).map(label)).toEqual([
      "section:today",
      "bundle:2^",
      "thread:b$",
      "section:yesterday",
      "thread:y^$",
    ]);
  });

  it("lists an open bundle's threads under it", () => {
    const s = sections();
    const key = (s[0]!.items[0] as { key: string }).key;
    expect(streamRows(s, new Set([key])).map(label)).toEqual([
      "section:today",
      "bundle:2+^",
      "nested-first:a",
      "nested-rest:c",
      "thread:b$",
      "section:yesterday",
      "thread:y^$",
    ]);
  });

  it("ends the card on an open bundle's last thread", () => {
    const s = buildStream([thread("a"), thread("c")], () => "Promotions", now);
    const key = (s[0]!.items[0] as { key: string }).key;
    expect(streamRows(s, new Set([key])).map(label)).toEqual([
      "section:today",
      "bundle:2+^",
      "nested-first:a",
      "nested-rest:c$",
    ]);
  });

  it("gives every row a unique key", () => {
    const s = sections();
    const rows = streamRows(s, new Set(s.flatMap((x) => x.items.flatMap((i) => (i.kind === "thread" ? [] : [i.key])))));
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
  });
});

describe("ruleBundleRows", () => {
  const bundle = (category: string, threads: Thread[], expanded: boolean): RuleBundle => ({
    category,
    count: threads.length,
    latestSender: null,
    latestSubject: null,
    expanded,
    threads: expanded ? threads : [],
  });

  it("lists open bundles' threads under them", () => {
    const rows = ruleBundleRows([bundle("Updates", [thread("u1"), thread("u2")], true), bundle("Social", [thread("s1")], false)]);
    expect(rows.map((r) => (r.kind === "ruleBundleThread" ? `${r.category}/${r.thread.id}` : r.key))).toEqual([
      "rule:Updates",
      "Updates/u1",
      "Updates/u2",
      "rule:Social",
    ]);
  });

  it("keys a rule bundle's threads apart from stream threads", () => {
    const rows = ruleBundleRows([bundle("Updates", [thread("a")], true)]);
    expect(rows[1]!.key).not.toBe("thread:a");
  });
});
