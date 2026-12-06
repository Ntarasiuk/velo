import type { ActionRef, Tier, TriageAction } from "@/services/db/decisions";
import type { SenderHistory } from "./history";

export type ActionMode = "off" | "suggest" | "auto";

export const ACTIONS: { id: TriageAction; label: string; describe: string; default: ActionMode }[] = [
  { id: "reply_later", label: "Reply Later", describe: "Mail that needs a reply goes on the Reply Later pile", default: "auto" },
  { id: "star", label: "Star", describe: "Star mail that matters to you personally (money, travel, deadlines, family)", default: "auto" },
  { id: "label", label: "Label", describe: "File mail under the label of yours it best fits", default: "auto" },
  { id: "set_aside", label: "Set Aside", describe: "Bookings, tickets and receipts you will want to find later", default: "suggest" },
  { id: "mark_read", label: "Mark read", describe: "Notifications and bulk mail you don't need to open", default: "suggest" },
  { id: "archive", label: "Archive", describe: "Bulk mail you never read leaves the inbox", default: "suggest" },
];

export type Modes = Record<TriageAction, ActionMode>;

export const DEFAULT_MODES: Modes = Object.fromEntries(ACTIONS.map((a) => [a.id, a.default])) as Modes;

/** What the model said, as probabilities. */
export interface ModelAnswers {
  reply: number;
  tier: Record<Tier, number>;
  important: number;
  reference: number;
  label: { id: string; p: number } | null;
}

/** Learned from the user's own outcomes; null until there is enough to learn from. */
export interface PersonalModel {
  needs: number[];
  noise: number[];
  trainedOn: number;
}

export interface Outcome {
  tier: Tier;
  needsP: number;
  noiseP: number;
  /** True when needs-you is close to the line, so a second opinion helps. */
  unsure: boolean;
  reason: string;
  /** Actions strong enough to apply on their own (when the action is set to automatic). */
  strong: ActionRef[];
  /** Weaker ones, offered as suggestions. */
  weak: ActionRef[];
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const clamp = (x: number) => Math.min(1, Math.max(0, x));

export function features(a: ModelAnswers, h: SenderHistory, hasList: boolean): number[] {
  const rate = (n: number) => (h.threads > 0 ? n / h.threads : 0);
  return [1, a.reply, a.tier.needs_you, a.tier.noise, a.important, Math.log1p(h.replied), rate(h.replied), rate(h.trashed), rate(h.opened), hasList ? 1 : 0];
}

export const predict = (w: number[], x: number[]) => sigmoid(w.reduce((s, wi, i) => s + wi * (x[i] ?? 0), 0));

/**
 * Turns the model's answers and the sender's history into a tier and actions.
 * History outranks the model: what the user did with a sender before is the best guide.
 */
export function decide(a: ModelAnswers, h: SenderHistory, hasList: boolean, personal: PersonalModel | null): Outcome {
  let needs = 0.5 * a.reply + 0.5 * a.tier.needs_you;
  let noise = a.tier.noise;
  const x = features(a, h, hasList);
  if (personal) {
    needs = 0.5 * needs + 0.5 * predict(personal.needs, x);
    noise = 0.5 * noise + 0.5 * predict(personal.noise, x);
  }
  const reasons: string[] = [];

  // The user's corrections for this sender are the strongest signal there is.
  const corrected = (Object.entries(h.corrections) as [Tier, number][]).sort((p, q) => q[1] - p[1])[0];
  if (corrected && corrected[1] >= 2) {
    if (corrected[0] === "needs_you") needs = Math.max(needs, 0.9);
    if (corrected[0] === "noise") noise = Math.max(noise, 0.9);
    if (corrected[0] === "can_wait") { needs = Math.min(needs, 0.3); noise = Math.min(noise, 0.4); }
    reasons.push("You've sorted this sender's mail before");
  }
  if (h.unsubscribed) {
    noise = Math.max(noise, 0.95);
    needs = Math.min(needs, 0.1);
    reasons.push("You unsubscribed from this sender");
  } else if (h.replied >= 2 || (h.replied >= 1 && h.threads <= 3)) {
    needs = Math.max(needs, 0.8);
    noise = Math.min(noise, 0.2);
    reasons.push(`You've replied to this sender ${h.replied === 1 ? "before" : `${h.replied} times`}`);
  } else if (h.threads >= 3 && h.replied === 0 && h.trashed / h.threads >= 0.6) {
    noise = Math.max(noise, 0.85);
    needs = Math.min(needs, 0.25);
    reasons.push(`You deleted ${h.trashed} of ${h.threads} earlier emails from this sender`);
  }
  needs = clamp(needs);
  noise = clamp(noise);

  let tier: Tier = "can_wait";
  if (needs >= 0.5 && needs >= noise) tier = "needs_you";
  // Bulk-looking mail about the user's own money, home or deadlines is kept, not swept.
  else if (noise >= 0.6 && a.important < 0.5) tier = "noise";

  if (reasons.length === 0) {
    if (tier === "needs_you") reasons.push(a.reply >= 0.5 ? "Asks something of you" : "Looks personal");
    else if (tier === "noise") reasons.push(hasList ? "Bulk mail with an unsubscribe link" : "Looks like marketing");
    else reasons.push(a.reference >= 0.6 ? "Looks like a receipt or booking" : "Informational, no reply needed");
  }

  const strong: ActionRef[] = [];
  const weak: ActionRef[] = [];
  const offer = (ref: ActionRef, p: number, strongAt: number, weakAt: number) => {
    if (p >= strongAt) strong.push(ref);
    else if (p >= weakAt) weak.push(ref);
  };
  if (tier === "needs_you") offer({ action: "reply_later" }, needs, 0.8, 0.5);
  if (tier !== "noise") offer({ action: "star" }, a.important, 0.9, 0.75);
  if (a.label) offer({ action: "label", labelId: a.label.id }, a.label.p, 0.85, 0.6);
  if (tier !== "needs_you") offer({ action: "set_aside" }, a.reference, 0.85, 0.65);
  if (tier === "noise") {
    offer({ action: "archive" }, noise, 0.9, 0.7);
    offer({ action: "mark_read" }, noise, 0.8, 0.6);
  } else if (tier === "can_wait" && a.reference < 0.65) {
    offer({ action: "mark_read" }, 1 - needs, 0.9, 0.8);
  }

  return { tier, needsP: needs, noiseP: noise, unsure: needs >= 0.35 && needs <= 0.65, reason: reasons.join(" · "), strong, weak };
}

/** Splits an outcome into actions to apply now and ones to offer, by the user's settings. */
export function plan(outcome: Outcome, modes: Modes, allowAuto: boolean): { apply: ActionRef[]; suggest: ActionRef[] } {
  const apply: ActionRef[] = [];
  const suggest: ActionRef[] = [];
  for (const ref of outcome.strong) {
    const mode = modes[ref.action];
    if (mode === "auto" && allowAuto) apply.push(ref);
    else if (mode !== "off") suggest.push(ref);
  }
  for (const ref of outcome.weak) if (modes[ref.action] !== "off") suggest.push(ref);
  // Archiving takes the thread out of view, so it runs last and never with Reply Later.
  if (apply.some((r) => r.action === "reply_later")) {
    return { apply: apply.filter((r) => r.action !== "archive"), suggest: suggest.filter((r) => r.action !== "archive") };
  }
  return { apply: [...apply.filter((r) => r.action !== "archive"), ...apply.filter((r) => r.action === "archive")], suggest };
}

/** Fits a logistic regression by gradient descent; small data, so plain and regularised. */
export function fitLogistic(xs: number[][], ys: number[], epochs = 400, rate = 0.3, l2 = 0.01): number[] {
  const dim = xs[0]?.length ?? 0;
  const w = new Array<number>(dim).fill(0);
  const n = xs.length;
  for (let e = 0; e < epochs; e++) {
    const grad = new Array<number>(dim).fill(0);
    for (let i = 0; i < n; i++) {
      const err = predict(w, xs[i]!) - ys[i]!;
      for (let j = 0; j < dim; j++) grad[j]! += err * xs[i]![j]!;
    }
    for (let j = 0; j < dim; j++) w[j]! -= rate * (grad[j]! / n + (j === 0 ? 0 : l2 * w[j]!));
  }
  return w;
}
