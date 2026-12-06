import { memo, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Sparkles, Undo2, X } from "lucide-react";
import { getDecision, effectiveTier, type ActionRef, type Tier } from "@/services/db/decisions";
import { acceptSuggestion, correctTier, dismissSuggestion, markDone, undoApplied } from "@/services/triage/actions";
import { useLabelStore } from "@/stores/labelStore";

const TRIAGE_CHANGED = "velo-triage-changed";

const TIERS: { id: Tier; label: string }[] = [
  { id: "needs_you", label: "Needs you" },
  { id: "can_wait", label: "Can wait" },
  { id: "noise", label: "Noise" },
];

const DONE: Record<ActionRef["action"], string> = {
  reply_later: "Added to Reply Later",
  star: "Starred",
  label: "Labelled",
  set_aside: "Set aside",
  mark_read: "Marked read",
  archive: "Archived",
};
const OFFER: Record<ActionRef["action"], string> = {
  reply_later: "Reply Later",
  star: "Star",
  label: "Label",
  set_aside: "Set aside",
  mark_read: "Mark read",
  archive: "Archive",
};

const CHIP = "inline-flex h-6 items-center gap-1 rounded-md px-2 text-[12px] transition-colors duration-150";

/** What the decision model made of this thread: its tier, why, what it did and what it suggests. */
export const TriageBar = memo(function TriageBar({ accountId, threadId }: { accountId: string; threadId: string }) {
  const client = useQueryClient();
  const queryKey = ["triage", accountId, threadId];
  const { data: decision } = useQuery({ queryKey, queryFn: () => getDecision(accountId, threadId) });
  const labelName = useLabelStore((s) => {
    const id = decision?.label_id;
    return id ? (s.labels.find((l) => l.id === id)?.name ?? null) : null;
  });

  useEffect(() => {
    const refresh = () => void client.invalidateQueries({ queryKey: ["triage"] });
    window.addEventListener(TRIAGE_CHANGED, refresh);
    return () => window.removeEventListener(TRIAGE_CHANGED, refresh);
  }, [client]);

  if (!decision || decision.dismissed) return null;
  const tier = effectiveTier(decision);
  const name = (ref: ActionRef, words: Record<ActionRef["action"], string>) =>
    ref.action === "label" && labelName ? `${words.label} “${labelName}”` : words[ref.action];

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border-secondary px-6 py-2 text-[12px]">
      <div role="radiogroup" aria-label="How this thread was sorted" className="flex items-center gap-0.5 rounded-md bg-bg-tertiary p-0.5">
        {TIERS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={tier === t.id}
            onClick={() => tier !== t.id && void correctTier(accountId, threadId, t.id)}
            className={`h-5 rounded-[5px] px-2 text-[11px] font-medium transition-[background-color,color,box-shadow] duration-150 ease-out ${
              tier === t.id
                ? "bg-bg-primary text-text-primary shadow-[0_0_0_0.5px_rgba(0,0,0,0.06),0_1px_2px_rgba(0,0,0,0.12)] dark:bg-white/15"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {decision.reason && (
        <span className="flex min-w-0 items-center gap-1 text-text-tertiary" title={decision.tier_override ? "You sorted this one" : undefined}>
          <Sparkles className="size-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{decision.tier_override ? "Sorted by you" : decision.reason}</span>
        </span>
      )}

      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        {decision.applied.map((ref) => (
          <span key={`a-${ref.action}-${ref.labelId ?? ""}`} className={`${CHIP} bg-bg-tertiary text-text-secondary`}>
            <Check className="size-3" aria-hidden="true" />
            {name(ref, DONE)}
            <button
              type="button"
              aria-label={`Undo: ${name(ref, DONE)}`}
              onClick={() => void undoApplied(accountId, threadId, ref)}
              className="ml-0.5 text-text-tertiary hover:text-text-primary"
            >
              <Undo2 className="size-3" />
            </button>
          </span>
        ))}
        {decision.suggestions.map((ref) => (
          <span key={`s-${ref.action}-${ref.labelId ?? ""}`} className={`${CHIP} bg-accent/10 text-accent`}>
            <button type="button" onClick={() => void acceptSuggestion(accountId, threadId, ref)} className="font-medium hover:text-accent-hover">
              {name(ref, OFFER)}
            </button>
            <button
              type="button"
              aria-label={`Dismiss suggestion: ${name(ref, OFFER)}`}
              onClick={() => void dismissSuggestion(accountId, threadId, ref)}
              className="text-accent/60 hover:text-accent"
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
        {tier === "needs_you" && (
          <button type="button" onClick={() => void markDone(accountId, threadId)} className={`${CHIP} text-text-tertiary hover:bg-bg-hover hover:text-text-primary`}>
            Done
          </button>
        )}
      </div>
    </div>
  );
});
