import { useComposerStore } from "@/stores/composerStore";
import { sendEmail } from "@/services/emailActions";
import { getSetting } from "@/services/db/settings";

export interface SendJob {
  accountId: string;
  raw: string;
  threadId?: string;
  /** Runs after a successful send (delete draft, archive, contacts). */
  onSent?: () => Promise<void> | void;
  /** Puts the message back in front of the user (undo, or a failed send). */
  restore: () => void;
}

interface Entry {
  job: SendJob;
  timer: ReturnType<typeof setTimeout>;
}

let pending: Entry | null = null;

function setVisible(visible: boolean) {
  useComposerStore.getState().setUndoSendVisible(visible);
}

async function run(entry: Entry): Promise<void> {
  if (pending === entry) {
    pending = null;
    setVisible(false);
  }
  const { job } = entry;
  let error: string | null = null;
  try {
    const result = await sendEmail(job.accountId, job.raw, job.threadId);
    if (!result.success) error = result.error ?? "Send failed";
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  if (error) {
    console.error("Failed to send email:", error);
    job.restore();
    useComposerStore.getState().setSendError(error);
    return;
  }
  try {
    await job.onSent?.();
  } catch (err) {
    console.error("Post-send step failed:", err);
  }
}

/** Sends after the undo delay. A send already waiting goes out now so each one keeps its own undo. */
export async function scheduleSend(job: SendJob): Promise<void> {
  if (pending) void flushPendingSend();
  const setting = await getSetting("undo_send_delay_seconds");
  const seconds = parseInt(setting ?? "5", 10);
  const delay = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : 5000;
  const entry: Entry = { job, timer: setTimeout(() => void run(entry), delay) };
  pending = entry;
  setVisible(true);
}

export function undoPendingSend(): void {
  const entry = pending;
  if (!entry) return;
  clearTimeout(entry.timer);
  pending = null;
  setVisible(false);
  entry.job.restore();
}

/** Sends a waiting message right away (window closing, or another send starting). */
export async function flushPendingSend(): Promise<void> {
  const entry = pending;
  if (!entry) return;
  clearTimeout(entry.timer);
  await run(entry);
}

export function hasPendingSend(): boolean {
  return pending !== null;
}
