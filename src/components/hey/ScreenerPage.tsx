import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldQuestion, ThumbsUp, ThumbsDown, Newspaper, Receipt, KeyRound, Undo2 } from "lucide-react";
import { PageShell } from "./PageShell";
import { Button } from "../ui/Button";
import { Switch } from "../ui/Switch";
import { EmptyState } from "../ui/EmptyState";
import { openSenderMail } from "@/services/senderMail";
import { peekThread } from "@/stores/threadPeekStore";
import {
  getDecidedSenders,
  getPendingSenders,
  type DbSenderRule,
  type PendingSender,
} from "@/services/db/senderRules";
import {
  generateSpeakeasyCode,
  getSpeakeasyCode,
  isScreenerEnabled,
  runSenderRules,
  screenIn,
  screenOut,
  setScreenerEnabled,
  setSpeakeasyCode,
} from "@/services/screener/screener";
import { queryKeys } from "@/services/query/keys";
import { formatRelativeDate } from "@/utils/date";

interface ScreenerData {
  enabled: boolean;
  pending: PendingSender[];
  history: DbSenderRule[];
}
const NO_PENDING: PendingSender[] = [];
const NO_HISTORY: DbSenderRule[] = [];

async function loadScreener(): Promise<ScreenerData> {
  const [enabled, pending, history] = await Promise.all([isScreenerEnabled(), getPendingSenders(), getDecidedSenders()]);
  return { enabled, pending, history };
}

/** New senders wait here for a yes or no before their mail reaches the inbox. */
export function ScreenerPage() {
  const queryClient = useQueryClient();
  // Decisions and new senders announce themselves as extras changes or syncs, which refresh this query.
  const { data } = useQuery({ queryKey: queryKeys.hey.screener(), queryFn: loadScreener });
  const enabled = data?.enabled ?? null;
  const pending = data?.pending ?? NO_PENDING;
  const history = data?.history ?? NO_HISTORY;
  const [showHistory, setShowHistory] = useState(false);
  const [code, setCode] = useState("");

  useEffect(() => {
    void getSpeakeasyCode().then(setCode);
  }, []);

  const patch = (change: (d: ScreenerData) => ScreenerData) =>
    queryClient.setQueryData<ScreenerData>(queryKeys.hey.screener(), (d) => (d ? change(d) : d));

  const toggle = async (on: boolean) => {
    patch((d) => ({ ...d, enabled: on }));
    await setScreenerEnabled(on);
    if (on) await runSenderRules();
    window.dispatchEvent(new Event("velo-sync-done"));
  };

  const decide = async (email: string, action: () => Promise<void>) => {
    patch((d) => ({ ...d, pending: d.pending.filter((s) => s.email !== email) }));
    await action();
  };

  const newCode = async () => {
    const next = generateSpeakeasyCode();
    setCode(next);
    await setSpeakeasyCode(next);
  };

  return (
    <PageShell
      icon={ShieldQuestion}
      title="Screener"
      count={pending.length}
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={() => setShowHistory((v) => !v)}>
            {showHistory ? "Waiting" : "History"}
          </Button>
          <Switch size="sm" label="Screen new senders" checked={enabled === true} onCheckedChange={toggle} />
        </>
      }
    >
      <div className="mx-auto w-full max-w-3xl px-6 py-4 space-y-4">
        {enabled && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-bg-secondary px-3 py-2.5 text-[12px] text-text-secondary">
            <KeyRound size={14} className="text-text-tertiary shrink-0" aria-hidden="true" />
            <span className="flex-1 min-w-48">
              {code
                ? <>Speakeasy code: <code className="select-all rounded-[5px] bg-bg-tertiary px-1.5 py-0.5 text-text-primary">{code}</code> — anyone who puts it in a subject line skips the Screener.</>
                : "A speakeasy code lets a new sender skip the Screener by putting it in the subject."}
            </span>
            <Button variant="secondary" size="xs" onClick={newCode}>{code ? "New code" : "Create code"}</Button>
            {code && (
              <Button variant="ghost" size="xs" onClick={async () => { setCode(""); await setSpeakeasyCode(""); }}>
                Remove
              </Button>
            )}
          </div>
        )}

        {enabled === false ? (
          <EmptyState
            icon={ShieldQuestion}
            title="The Screener is off"
            subtitle="Turn it on and the first email from anyone new waits here until you say yes or no. Everyone who has already written to you stays in."
          />
        ) : showHistory ? (
          history.length === 0 ? (
            <EmptyState icon={ShieldQuestion} title="No decisions yet" />
          ) : (
            <ul className="divide-y divide-border-secondary">
              {history.map((rule) => (
                <li key={rule.email} className="flex items-center gap-3 py-2">
                  <span className="flex-1 min-w-0 truncate text-[13px] text-text-primary">{rule.email}</span>
                  <span className={`text-[12px] ${rule.decision === "in" ? "text-text-secondary" : "text-danger"}`}>
                    {rule.decision === "in" ? `In${rule.destination && rule.destination !== "Primary" ? ` · ${rule.destination === "Newsletters" ? "Feed" : "Paper Trail"}` : ""}` : "Screened out"}
                  </span>
                  <Button
                    variant="ghost"
                    size="xs"
                    icon={<Undo2 className="size-3.5" />}
                    onClick={() => (rule.decision === "in" ? screenOut(rule.email) : screenIn(rule.email))}
                  >
                    {rule.decision === "in" ? "Screen out" : "Let in"}
                  </Button>
                </li>
              ))}
            </ul>
          )
        ) : pending.length === 0 ? (
          <EmptyState icon={ThumbsUp} title="Nobody is waiting" subtitle="New senders will show up here." />
        ) : (
          <ul className="divide-y divide-border-secondary">
            {pending.map((s) => (
              <li key={s.email} className="py-3.5">
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => void peekThread(s.latest_account_id, s.latest_thread_id)}
                    className="-mx-2 -my-1 flex-1 min-w-0 rounded-md px-2 py-1 text-left transition-colors duration-150 ease-out hover:bg-bg-hover"
                    title="Read this email"
                  >
                    <div className="flex items-baseline gap-2">
                      <span className="truncate text-[13px] font-semibold text-text-primary">{s.name ?? s.email}</span>
                      {s.name && <span className="truncate text-[12px] text-text-tertiary">{s.email}</span>}
                      {s.latest_at && (
                        <span className="ml-auto shrink-0 text-[12px] tabular-nums text-text-tertiary">{formatRelativeDate(s.latest_at)}</span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-[13px] text-text-primary">{s.latest_subject ?? "(No subject)"}</div>
                    {s.latest_snippet && <div className="mt-0.5 line-clamp-2 text-[12px] leading-4 text-text-secondary">{s.latest_snippet}</div>}
                  </button>
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <Button variant="primary" size="sm" icon={<ThumbsUp className="size-3.5" />} onClick={() => decide(s.email, () => screenIn(s.email))}>
                    Yes
                  </Button>
                  <Button variant="secondary" size="sm" icon={<Newspaper className="size-3.5" />} onClick={() => decide(s.email, () => screenIn(s.email, "Newsletters"))}>
                    Yes, to The Feed
                  </Button>
                  <Button variant="secondary" size="sm" icon={<Receipt className="size-3.5" />} onClick={() => decide(s.email, () => screenIn(s.email, "Updates"))}>
                    Yes, to Paper Trail
                  </Button>
                  <Button variant="secondary" size="sm" icon={<ThumbsDown className="size-3.5" />} onClick={() => decide(s.email, () => screenOut(s.email))}>
                    No
                  </Button>
                  {s.thread_count > 1 && (
                    <button
                      type="button"
                      onClick={() => openSenderMail(s.email, s.name)}
                      className="ml-auto text-[11px] tabular-nums text-text-tertiary transition-colors duration-150 hover:text-text-primary"
                    >
                      All {s.thread_count} conversations
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </PageShell>
  );
}
