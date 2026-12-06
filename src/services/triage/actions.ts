import { getDecision, updateDecision, type ActionRef, type Tier } from "@/services/db/decisions";
import { addThreadLabel, removeThreadLabel, markThreadRead, starThread } from "@/services/emailActions";
import { setPile } from "@/services/threadExtrasActions";
import { recordSignal } from "@/services/signals";
import { TRIAGE_CHANGED } from "./triage";

const changed = () => {
  window.dispatchEvent(new Event(TRIAGE_CHANGED));
  window.dispatchEvent(new Event("velo-extras-changed"));
};

const same = (a: ActionRef, b: ActionRef) => a.action === b.action && (a.labelId ?? null) === (b.labelId ?? null);

async function run(accountId: string, threadId: string, ref: ActionRef, undo: boolean): Promise<void> {
  const thread = { id: threadId, accountId };
  switch (ref.action) {
    case "reply_later": return setPile(thread, undo ? null : "reply_later");
    case "set_aside": return setPile(thread, undo ? null : "set_aside");
    case "star": { await starThread(accountId, threadId, [], !undo); return; }
    case "label": {
      if (!ref.labelId) return;
      await (undo ? removeThreadLabel : addThreadLabel)(accountId, threadId, ref.labelId);
      return;
    }
    case "mark_read": { await markThreadRead(accountId, threadId, [], undo ? false : true); return; }
    case "archive": { await (undo ? addThreadLabel(accountId, threadId, "INBOX") : import("@/services/emailActions").then((m) => m.archiveThread(accountId, threadId, []))); return; }
  }
}

/** The user took a suggestion. Counted as the user's own choice. */
export async function acceptSuggestion(accountId: string, threadId: string, ref: ActionRef): Promise<void> {
  const d = await getDecision(accountId, threadId);
  if (!d) return;
  recordSignal("triage_accept", accountId, threadId, { action: ref.action });
  await run(accountId, threadId, ref, false);
  await updateDecision(accountId, threadId, {
    suggestions: d.suggestions.filter((s) => !same(s, ref)),
    applied: [...d.applied, ref],
  });
  changed();
}

export async function dismissSuggestion(accountId: string, threadId: string, ref: ActionRef): Promise<void> {
  const d = await getDecision(accountId, threadId);
  if (!d) return;
  recordSignal("triage_dismiss", accountId, threadId, { action: ref.action });
  await updateDecision(accountId, threadId, { suggestions: d.suggestions.filter((s) => !same(s, ref)) });
  changed();
}

/** Reverse something triage did. A strong sign it got this one wrong. */
export async function undoApplied(accountId: string, threadId: string, ref: ActionRef): Promise<void> {
  const d = await getDecision(accountId, threadId);
  if (!d) return;
  recordSignal("triage_undo", accountId, threadId, { action: ref.action });
  await run(accountId, threadId, ref, true);
  await updateDecision(accountId, threadId, { applied: d.applied.filter((a) => !same(a, ref)) });
  changed();
}

/** The user says which tier this thread belongs in. Learned from, per sender and in the personal model. */
export async function correctTier(accountId: string, threadId: string, tier: Tier): Promise<void> {
  const d = await getDecision(accountId, threadId);
  if (!d) return;
  recordSignal("triage_correct", accountId, threadId, { from: d.tier_override ?? d.tier, to: tier });
  await updateDecision(accountId, threadId, { tier_override: tier === d.tier ? null : tier, dismissed: 0 });
  changed();
}

/** Take a thread off the Needs You list without saying it was wrong (dealt with). */
export async function markDone(accountId: string, threadId: string): Promise<void> {
  recordSignal("triage_done", accountId, threadId);
  await updateDecision(accountId, threadId, { dismissed: 1 });
  changed();
}
