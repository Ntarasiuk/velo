import { describe, it, expect } from "vitest";
import { DEFAULT_MODES, decide, fitLogistic, plan, predict, type ModelAnswers } from "./policy";
import { EMPTY_HISTORY, type SenderHistory } from "./history";

const answers = (over: Partial<ModelAnswers> = {}): ModelAnswers => ({
  reply: 0.1,
  tier: { needs_you: 0.1, can_wait: 0.6, noise: 0.3 },
  important: 0.1,
  reference: 0.1,
  label: null,
  ...over,
});
const history = (over: Partial<SenderHistory> = {}): SenderHistory => ({ ...EMPTY_HISTORY, ...over });

describe("triage policy", () => {
  it("puts a direct question in Needs you and Reply Later", () => {
    const o = decide(answers({ reply: 0.95, tier: { needs_you: 0.9, can_wait: 0.05, noise: 0.05 } }), history(), false, null);
    expect(o.tier).toBe("needs_you");
    expect(o.strong).toContainEqual({ action: "reply_later" });
  });

  it("trusts a sender the user keeps replying to over a cold model", () => {
    const o = decide(answers(), history({ threads: 5, replied: 4 }), false, null);
    expect(o.tier).toBe("needs_you");
    expect(o.reason).toMatch(/replied to this sender 4 times/);
  });

  it("treats an unsubscribed sender as noise whatever the model says", () => {
    const o = decide(answers({ reply: 0.9, tier: { needs_you: 0.8, can_wait: 0.1, noise: 0.1 } }), history({ threads: 3, unsubscribed: true }), true, null);
    expect(o.tier).toBe("noise");
  });

  it("follows the user's corrections for a sender", () => {
    const o = decide(answers({ tier: { needs_you: 0.05, can_wait: 0.15, noise: 0.8 } }), history({ threads: 4, corrections: { needs_you: 2, can_wait: 0, noise: 0 } }), true, null);
    expect(o.tier).toBe("needs_you");
  });

  it("offers archive for confident noise", () => {
    const o = decide(answers({ important: 0.1, tier: { needs_you: 0.01, can_wait: 0.04, noise: 0.95 } }), history(), true, null);
    expect(o.tier).toBe("noise");
    expect(o.strong).toContainEqual({ action: "archive" });
  });

  it("keeps bulk-looking mail that matters personally", () => {
    const o = decide(answers({ important: 0.6, tier: { needs_you: 0.05, can_wait: 0.1, noise: 0.85 } }), history(), true, null);
    expect(o.tier).toBe("can_wait");
  });

  it("applies only automatic actions, and only to new mail", () => {
    const o = decide(answers({ reply: 0.95, important: 0.95, tier: { needs_you: 0.9, can_wait: 0.05, noise: 0.05 } }), history(), false, null);
    const modes = { ...DEFAULT_MODES, star: "suggest" as const };
    expect(plan(o, modes, true)).toEqual({ apply: [{ action: "reply_later" }], suggest: [{ action: "star" }] });
    expect(plan(o, modes, false).apply).toEqual([]);
    expect(plan(o, { ...modes, reply_later: "off" }, true).suggest).toEqual([{ action: "star" }]);
  });

  it("never archives a thread it puts on Reply Later", () => {
    const outcome = { tier: "needs_you" as const, needsP: 0.9, noiseP: 0.95, unsure: false, reason: "", strong: [{ action: "reply_later" as const }, { action: "archive" as const }], weak: [] };
    const modes = { ...DEFAULT_MODES, archive: "auto" as const };
    expect(plan(outcome, modes, true).apply).toEqual([{ action: "reply_later" }]);
  });

  it("learns a separable rule", () => {
    const xs = Array.from({ length: 60 }, (_, i) => [1, i % 2]);
    const ys = xs.map((x) => x[1]!);
    const w = fitLogistic(xs, ys, 800, 0.5);
    expect(predict(w, [1, 1])).toBeGreaterThan(0.8);
    expect(predict(w, [1, 0])).toBeLessThan(0.2);
  });
});
