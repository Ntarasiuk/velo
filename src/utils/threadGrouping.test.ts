import { groupRows, groupThreads, normalizeSubject, timeBucket, type GroupRow } from "./threadGrouping";
import type { Thread } from "@/stores/threadStore";

function thread(over: Partial<Thread>): Thread {
  return {
    id: Math.random().toString(36),
    accountId: "a",
    subject: "Hello",
    snippet: null,
    lastMessageAt: 0,
    messageCount: 1,
    isRead: true,
    isStarred: false,
    isPinned: false,
    isMuted: false,
    hasAttachments: false,
    labelIds: [],
    fromName: null,
    fromAddress: "x@example.com",
    ...over,
  };
}

describe("normalizeSubject", () => {
  it("strips stacked reply and forward prefixes", () => {
    expect(normalizeSubject("Re: RE: Fwd:  Lunch   plans")).toBe("Lunch plans");
    expect(normalizeSubject(null)).toBe("");
    expect(normalizeSubject("Regarding lunch")).toBe("Regarding lunch");
  });
});

describe("groupThreads", () => {
  it("groups by sender case-insensitively, biggest group first", () => {
    const groups = groupThreads(
      [
        thread({ fromAddress: "a@x.com" }),
        thread({ fromAddress: "News@Shop.com", fromName: "Shop", isRead: false }),
        thread({ fromAddress: "news@shop.com", fromName: "Shop" }),
      ],
      "sender",
    );
    expect(groups.map((g) => [g.key, g.threads.length])).toEqual([
      ["news@shop.com", 2],
      ["a@x.com", 1],
    ]);
    expect(groups[0]!.unreadCount).toBe(1);
    expect(groups[0]!.title).toBe("Shop");
  });

  it("groups by organisation domain, counting senders", () => {
    const groups = groupThreads(
      [
        thread({ fromAddress: "orders@mail.amazon.com" }),
        thread({ fromAddress: "Orders@amazon.com" }),
        thread({ fromAddress: "orders@amazon.com" }),
        thread({ fromAddress: "news@bbc.co.uk" }),
        thread({ fromAddress: null }),
      ],
      "domain",
    );
    expect(groups.map((g) => [g.key, g.threads.length])).toEqual([
      ["amazon.com", 3],
      ["bbc.co.uk", 1],
      ["unknown", 1],
    ]);
    expect(groups[0]!.subtitle).toBe("2 senders");
    expect(groups[0]!.email).toBe("orders@amazon.com");
    expect(groups[1]!.subtitle).toBe("news@bbc.co.uk");
  });

  it("groups by normalized subject", () => {
    const groups = groupThreads(
      [thread({ subject: "Invoice" }), thread({ subject: "RE: invoice" }), thread({ subject: null })],
      "subject",
    );
    expect(groups[0]!.threads).toHaveLength(2);
    expect(groups[1]!.title).toBe("(No subject)");
  });

  it("groups by time, newest bucket first", () => {
    const now = new Date(2026, 5, 15, 12).getTime();
    const day = 86_400_000;
    const groups = groupThreads(
      [
        thread({ lastMessageAt: now - 100 * day }),
        thread({ lastMessageAt: now - 3 * day }),
        thread({ lastMessageAt: now - 1000 }),
      ],
      "time",
      now,
    );
    expect(groups.map((g) => g.key)).toEqual(["today", "week", "m-2026-2"]);
    expect(timeBucket(now - day, now).key).toBe("yesterday");
  });

  it("returns nothing when grouping is off", () => {
    expect(groupThreads([thread({})], "none")).toEqual([]);
  });
});

describe("groupRows", () => {
  const label = (r: GroupRow) =>
    r.kind === "thread" ? r.thread.id : r.kind === "more" ? `more:${r.next}` : r.kind === "group" ? `${r.key}${r.expanded ? "+" : ""}` : r.key;
  const groups = () =>
    groupThreads(
      [
        ...Array.from({ length: 5 }, (_, i) => thread({ id: `a${i}`, fromAddress: "a@x.com" })),
        thread({ id: "b0", fromAddress: "b@x.com" }),
      ],
      "sender",
    );

  it("starts with the summary and lists collapsed groups as headers", () => {
    expect(groupRows(groups(), new Set(), () => 2, 2).map(label)).toEqual(["summary", "group:a@x.com", "group:b@x.com"]);
  });

  it("shows an open group's threads up to its limit, then a Show more row", () => {
    expect(groupRows(groups(), new Set(["a@x.com", "b@x.com"]), () => 2, 2).map(label)).toEqual([
      "summary",
      "group:a@x.com+",
      "a0",
      "a1",
      "more:2",
      "group:b@x.com+",
      "b0",
    ]);
  });

  it("offers only the threads that are left", () => {
    const rows = groupRows(groups(), new Set(["a@x.com"]), () => 4, 2);
    expect(rows.map(label)).toEqual(["summary", "group:a@x.com+", "a0", "a1", "a2", "a3", "more:1", "group:b@x.com"]);
  });

  it("drops Show more once every thread is shown", () => {
    const rows = groupRows(groups(), new Set(["a@x.com"]), () => 50, 50);
    expect(rows.some((r) => r.kind === "more")).toBe(false);
  });
});
