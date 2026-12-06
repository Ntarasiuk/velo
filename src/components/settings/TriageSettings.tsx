import { useEffect, useState } from "react";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { Button } from "@/components/ui/Button";
import { getSetting, setSetting } from "@/services/db/settings";
import { ACTIONS, type ActionMode, type Modes } from "@/services/triage/policy";
import { getModes, getPersonalModel, isModelInstalled, maybeLearn, resetAutoSince, runTriage, setMode } from "@/services/triage/triage";

const MODE_OPTIONS = [
  { value: "auto", label: "Automatic" },
  { value: "suggest", label: "Suggest" },
  { value: "off", label: "Off" },
] as const;

/** Settings for the local decision model that sorts incoming mail. */
export function TriageSettings() {
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [askClaude, setAskClaude] = useState(false);
  const [modes, setModes] = useState<Modes | null>(null);
  const [learned, setLearned] = useState<number | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    void isModelInstalled().then(setInstalled);
    void getSetting("triage_enabled").then((v) => setEnabled(v !== "false"));
    void getSetting("triage_ask_claude").then((v) => setAskClaude(v === "true"));
    void getModes().then(setModes);
    void getPersonalModel().then((m) => setLearned(m?.trainedOn ?? null));
  }, []);

  const run = async () => {
    setStatus("Sorting…");
    const s = await runTriage();
    setStatus(
      s.error
        ? `Failed: ${s.error}`
        : `Sorted ${s.decided}: ${s.byTier.needs_you} need you, ${s.byTier.can_wait} can wait, ${s.byTier.noise} noise; ${s.applied} actions taken`,
    );
  };
  const learn = async () => {
    setStatus("Learning from what you did with past mail…");
    const r = await maybeLearn(true);
    setStatus(r.trained ? `Learned from ${r.examples} threads` : `Not enough outcomes yet (${r.examples} usable threads)`);
    if (r.trained) setLearned(r.examples);
  };

  return (
    <div className="space-y-3">
      {installed === false && (
        <p className="text-xs text-warning">
          The decision model isn't installed. Run <code>tools/velo-decider/setup.sh</code> (about 6 GB).
        </p>
      )}
      <div className="flex items-center justify-between">
        <div>
          <span className="text-[13px] text-text-primary">Sort incoming mail</span>
          <p className="text-xs text-text-tertiary mt-0.5">
            A model on this Mac decides what needs you, what can wait and what is noise. Mail stays on this Mac unless "Ask Claude when unsure" is on.
          </p>
        </div>
        <Switch
          size="md"
          aria-label="Sort incoming mail"
          checked={enabled}
          onCheckedChange={(on) => {
            setEnabled(on);
            void setSetting("triage_enabled", on ? "true" : "false");
            // Automatic actions start from now, not from when it was first on.
            if (on) void resetAutoSince();
          }}
          className="ml-4"
        />
      </div>
      <div className="flex items-center justify-between">
        <div>
          <span className="text-[13px] text-text-primary">Ask Claude when unsure</span>
          <p className="text-xs text-text-tertiary mt-0.5">Up to six borderline emails per sync are sent to your AI provider for a second opinion</p>
        </div>
        <Switch
          size="md"
          aria-label="Ask Claude when unsure"
          checked={askClaude}
          onCheckedChange={(on) => {
            setAskClaude(on);
            void setSetting("triage_ask_claude", on ? "true" : "false");
          }}
          className="ml-4"
        />
      </div>

      {modes &&
        ACTIONS.map((a) => (
          <div key={a.id} className="flex items-center justify-between">
            <div>
              <span className="text-[13px] text-text-primary">{a.label}</span>
              <p className="text-xs text-text-tertiary mt-0.5">{a.describe}</p>
            </div>
            <Select<ActionMode>
              aria-label={`${a.label}: what triage does`}
              size="sm"
              className="w-32 ml-4"
              options={MODE_OPTIONS}
              value={modes[a.id]}
              onValueChange={(mode) => {
                setModes({ ...modes, [a.id]: mode });
                void setMode(a.id, mode);
              }}
            />
          </div>
        ))}
      <p className="text-xs text-text-tertiary">
        Automatic actions apply only to mail that arrives after triage was turned on, and each can be undone from the thread.
        {learned ? ` Personalised from ${learned} of your threads.` : " Not yet personalised to you."}
      </p>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="secondary" onClick={run} disabled={!installed || !enabled}>
          Sort inbox now
        </Button>
        <Button size="sm" variant="secondary" onClick={learn} disabled={!installed}>
          Learn from my mail
        </Button>
        {status && <span className="text-xs text-text-tertiary">{status}</span>}
      </div>
    </div>
  );
}
