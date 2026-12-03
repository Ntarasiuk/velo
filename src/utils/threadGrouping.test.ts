import { groupThreads, normalizeSubject, timeBucket } from "./threadGrouping";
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
