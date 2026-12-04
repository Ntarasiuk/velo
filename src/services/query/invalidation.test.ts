import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { createTestQueryClient } from "@/test/queryClient";
import { idsSignature, isPileListKey, queryKeys, type ThreadViewKey } from "./keys";
import { installQueryInvalidation, invalidateCountsSoon } from "./invalidation";

const INBOX_VIEW: ThreadViewKey = {
  kind: "label",
  accountId: "acct-1",
  labelId: "INBOX",
  readFilter: "all",
  unreadFirst: false,
  full: false,
};
const PILE_VIEW: ThreadViewKey = { kind: "pile", accountId: null, pile: "reply_later", readFilter: "all" };

describe("query keys", () => {
  it("gives every view setting its own list key", () => {
    const base = queryKeys.threads.list(INBOX_VIEW);
    const variants: ThreadViewKey[] = [
      { ...INBOX_VIEW, accountId: null },
      { ...INBOX_VIEW, labelId: "STARRED" },
      { ...INBOX_VIEW, readFilter: "unread" },
      { ...INBOX_VIEW, unreadFirst: true },
      { ...INBOX_VIEW, full: true },
    ];
    const hashes = new Set([base, ...variants.map(queryKeys.threads.list)].map((k) => JSON.stringify(k)));
    expect(hashes.size).toBe(variants.length + 1);
  });

  it("nests every list and row extra under the threads prefix", () => {
    for (const key of [
      queryKeys.threads.list(INBOX_VIEW),
      queryKeys.threads.categoriesOf(null, "x"),
      queryKeys.threads.previewsOf("x"),
    ]) {
      expect(key.slice(0, 1)).toEqual(queryKeys.threads.all);
    }
    expect(queryKeys.threads.list(INBOX_VIEW).slice(0, 2)).toEqual(queryKeys.threads.lists());
  });

  it("tells pile lists apart", () => {
    expect(isPileListKey(queryKeys.threads.list(PILE_VIEW))).toBe(true);
    expect(isPileListKey(queryKeys.threads.list(INBOX_VIEW))).toBe(false);
    expect(isPileListKey(queryKeys.counts.hey())).toBe(false);
  });

  it("signs id lists compactly and stably", () => {
    const ids = Array.from({ length: 16000 }, (_, i) => `thread-${i}`).join(",");
    expect(idsSignature(ids)).toBe(idsSignature(ids));
    expect(idsSignature(ids)).not.toBe(idsSignature(ids.replace("thread-5,", "thread-x,")));
    expect(idsSignature(ids).length).toBeLessThan(20);
  });
});

describe("invalidation", () => {
  let client: QueryClient;
  let uninstall: () => void;

  /** Seed every key so invalidation has something to mark stale. */
  const keys: Record<string, QueryKey> = {
    inbox: queryKeys.threads.list(INBOX_VIEW),
    pile: queryKeys.threads.list(PILE_VIEW),
    categories: queryKeys.threads.categoriesOf("acct-1", "sig"),
    categoryUnread: queryKeys.counts.categoryUnread("acct-1"),
    smartFolders: queryKeys.counts.smartFolderUnread("acct-1", "sig"),
    hey: queryKeys.counts.hey(),
    bundles: queryKeys.bundles.rules("acct-1"),
    senders: queryKeys.bundles.senders(),
    screener: queryKeys.hey.screener(),
    feed: queryKeys.hey.feed(),
  };
  const stale = () =>
    Object.entries(keys)
      .filter(([, key]) => client.getQueryState(key)?.isInvalidated)
      .map(([name]) => name)
      .sort();

  beforeEach(() => {
    vi.useFakeTimers();
    client = createTestQueryClient();
    for (const key of Object.values(keys)) client.setQueryData(key, 1);
    uninstall = installQueryInvalidation(client);
  });

  afterEach(() => {
    uninstall();
    vi.useRealTimers();
  });

  it("marks everything stale once a burst of sync completions settles", async () => {
    for (let i = 0; i < 5; i++) window.dispatchEvent(new Event("velo-sync-done"));
    expect(stale()).toEqual([]);
    await vi.advanceTimersByTimeAsync(500);
    expect(stale()).toEqual(Object.keys(keys).sort());
  });

  it("debounces: one invalidation per burst", async () => {
    const spy = vi.spyOn(client, "invalidateQueries");
    window.dispatchEvent(new Event("velo-sync-done"));
    await vi.advanceTimersByTimeAsync(300);
    window.dispatchEvent(new Event("velo-sync-done"));
    await vi.advanceTimersByTimeAsync(300);
    expect(spy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    // One call per key family.
    expect(spy).toHaveBeenCalledTimes(4);
  });

  it("refreshes only extras-built data when extras change", async () => {
    window.dispatchEvent(new Event("velo-extras-changed"));
    await vi.advanceTimersByTimeAsync(0);
    expect(stale()).toEqual(["feed", "hey", "pile", "screener", "senders"]);
  });

  it("coalesces count refreshes after a burst of actions", async () => {
    const spy = vi.spyOn(client, "invalidateQueries");
    for (let i = 0; i < 50; i++) invalidateCountsSoon(client);
    await vi.advanceTimersByTimeAsync(1000);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(stale()).toEqual(["categoryUnread", "hey", "smartFolders"]);
  });

  it("stops listening once uninstalled", async () => {
    uninstall();
    window.dispatchEvent(new Event("velo-sync-done"));
    window.dispatchEvent(new Event("velo-extras-changed"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(stale()).toEqual([]);
  });
});
