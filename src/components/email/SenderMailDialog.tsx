import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, MailOpen, Trash2 } from "lucide-react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { useAccountStore } from "@/stores/accountStore";
import { navigateToThread } from "@/router/navigate";
import { formatRelativeDate } from "@/utils/date";
import {
  actOnSender,
  getLocalThreadsFromSender,
  type SenderAction,
  type SenderThread,
} from "@/services/senderMail";

const SHOWN = 200;
const DONE_LABEL: Record<SenderAction, string> = {
  markRead: "marked as read",
  archive: "archived",
  trash: "moved to Trash",
};

interface Target {
  email: string;
  name: string | null;
}

/** Everything from one sender, with actions on all of it. Opened with `openSenderMail`. */
export function SenderMailDialog() {
  const [target, setTarget] = useState<Target | null>(null);
  const [threads, setThreads] = useState<SenderThread[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const accounts = useAccountStore((s) => s.accounts);
  const accountEmails = useMemo(() => new Map(accounts.map((a) => [a.id, a.email])), [accounts]);

  useEffect(() => {
    const open = (e: Event) => {
      const detail = (e as CustomEvent<Target>).detail;
      if (!detail?.email) return;
      setTarget(detail);
      setThreads(null);
      setStatus(null);
    };
    window.addEventListener("velo-sender-mail", open);
    return () => window.removeEventListener("velo-sender-mail", open);
  }, []);

  const email = target?.email;
  const load = useCallback(async () => {
    if (!email) return;
    setThreads(await getLocalThreadsFromSender(email).catch(() => []));
  }, [email]);

  useEffect(() => {
    void load();
  }, [load]);

  const close = useCallback(() => {
    if (!busy) setTarget(null);
  }, [busy]);

  const run = async (action: SenderAction) => {
    if (!email) return;
    setStatus(null);
    setBusy("Looking for mail…");
    try {
      const result = await actOnSender(email, action, (done, total) => setBusy(`Working… ${done} of ${total}`));
      const parts = [`${result.done} conversation${result.done === 1 ? "" : "s"} ${DONE_LABEL[action]}`];
      if (result.failed > 0) parts.push(`${result.failed} failed`);
      if (result.localOnlyAccounts.length > 0) {
        parts.push(`only mail synced to this device was covered for ${result.localOnlyAccounts.join(", ")}`);
      }
      setStatus(parts.join(" · "));
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(null);
      await load();
    }
  };

  if (!target) return null;

  const total = threads?.length ?? 0;
  const unread = threads?.filter((t) => !t.isRead).length ?? 0;
  const inInbox = threads?.filter((t) => t.inInbox).length ?? 0;
  const multiAccount = accounts.length > 1;

  return (
    <>
      <Modal isOpen onClose={close} title={`Mail from ${target.name ?? target.email}`} width="w-[min(44rem,calc(100%-2rem))]">
        <div className="flex flex-col max-h-[70vh]">
          <div className="px-4 py-3 border-b border-border-primary">
            <div className="text-xs text-text-tertiary">
              {target.email}
              {threads && ` · ${total} conversation${total === 1 ? "" : "s"} on this device, ${unread} unread, ${inInbox} in inbox`}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <Button variant="secondary" className="border border-border-primary" icon={<MailOpen className="size-3.5" />} disabled={!!busy} onClick={() => run("markRead")}>
                Mark all as read
              </Button>
              <Button variant="secondary" className="border border-border-primary" icon={<Archive className="size-3.5" />} disabled={!!busy} onClick={() => run("archive")}>
                Archive all
              </Button>
              <Button variant="danger" icon={<Trash2 className="size-3.5" />} disabled={!!busy} onClick={() => setConfirmDelete(true)}>
                Delete all
              </Button>
              <span role="status" className="text-xs text-text-secondary">
                {busy ?? status}
              </span>
            </div>
            <p className="mt-2 text-xs text-text-tertiary">
              Actions cover every account, including older mail on Gmail's servers that is not synced to this device.
            </p>
          </div>

          <div className="min-h-0 overflow-y-auto divide-y divide-border-primary">
            {threads === null ? (
              <div className="px-4 py-6 text-sm text-text-tertiary">Loading…</div>
            ) : total === 0 ? (
              <div className="px-4 py-6 text-sm text-text-tertiary">No mail from this sender is synced to this device.</div>
            ) : (
              threads.slice(0, SHOWN).map((t) => (
                <button
                  key={`${t.accountId}:${t.id}`}
                  type="button"
                  onClick={() => {
                    useAccountStore.getState().setActiveAccount(t.accountId);
                    navigateToThread(t.id);
                    setTarget(null);
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-bg-hover"
                >
                  <span className={`min-w-0 flex-1 truncate text-sm ${t.isRead ? "text-text-secondary" : "font-semibold text-text-primary"}`}>
                    {t.subject ?? "(No subject)"}
                    {t.snippet && <span className="font-normal text-text-tertiary"> — {t.snippet}</span>}
                  </span>
                  {multiAccount && (
                    <span className="hidden sm:block max-w-36 truncate shrink-0 rounded-full bg-bg-tertiary px-1.5 text-[0.625rem] leading-4 text-text-tertiary">
                      {accountEmails.get(t.accountId)}
                    </span>
                  )}
                  <span className="w-16 shrink-0 text-right text-xs text-text-tertiary">{formatRelativeDate(t.lastMessageAt)}</span>
                </button>
              ))
            )}
            {total > SHOWN && (
              <div className="px-4 py-2 text-xs text-text-tertiary">Showing the newest {SHOWN} of {total}. Actions apply to all of them.</div>
            )}
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          void run("trash");
        }}
        title={`Delete all mail from ${target.name ?? target.email}?`}
        message={`Every conversation from ${target.email}, in all accounts, moves to Trash. That includes older mail not shown here. Trash keeps it for 30 days.`}
        confirmLabel="Delete all"
        variant="danger"
      />
    </>
  );
}
