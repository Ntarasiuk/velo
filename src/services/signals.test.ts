import { describe, it, expect, vi, beforeEach } from "vitest";

const addInteractions = vi.fn((..._args: unknown[]) => Promise.resolve());
const addBareInteraction = vi.fn((..._args: unknown[]) => Promise.resolve());
vi.mock("@/services/db/interactions", () => ({
  addInteractions: (...args: unknown[]) => addInteractions(...args),
  addBareInteraction: (...args: unknown[]) => addBareInteraction(...args),
  threadIdOfMessage: () => Promise.resolve("t1"),
}));

import { recordSignal, runAs, signalOfAction } from "./signals";

describe("signals", () => {
  beforeEach(() => {
    addInteractions.mockClear();
    addBareInteraction.mockClear();
  });

  it("records the user's own action against each distinct thread", () => {
    recordSignal("archive", "a", ["t1", "t1", "t2"], { bulk: 2 });
    expect(addInteractions).toHaveBeenCalledWith("a", ["t1", "t2"], "archive", "user", '{"bulk":2}', expect.any(Number));
  });

  it("records an event without a thread as a bare row", () => {
    recordSignal("send_new", "a", null);
    expect(addBareInteraction).toHaveBeenCalledWith("a", "send_new", "user", null, expect.any(Number));
  });

  it("attributes work inside runAs to that actor until its promise settles", async () => {
    let release!: () => void;
    const running = runAs("agent", () => new Promise<void>((resolve) => { release = resolve; }));
    recordSignal("trash", "a", "t1");
    runAs("auto", () => recordSignal("label_add", "a", "t1"));
    release();
    await running;
    await Promise.resolve();
    recordSignal("trash", "a", "t2");
    expect(addInteractions.mock.calls.map((c) => c[3])).toEqual(["agent", "agent", "user"]);
  });

  it("restores the actor when the wrapped call throws", () => {
    expect(() => runAs("auto", () => { throw new Error("x"); })).toThrow("x");
    recordSignal("open", "a", "t1");
    expect(addInteractions.mock.calls[0]?.[3]).toBe("user");
  });

  it("maps mail actions to signals and skips drafts", () => {
    expect(signalOfAction({ type: "markRead", read: false })).toEqual({ kind: "mark_unread" });
    expect(signalOfAction({ type: "sendMessage", threadId: "t" })).toEqual({ kind: "reply" });
    expect(signalOfAction({ type: "sendMessage" })).toEqual({ kind: "send_new" });
    expect(signalOfAction({ type: "createDraft" })).toBeNull();
  });
});
