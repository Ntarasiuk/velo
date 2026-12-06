import { Debouncer } from "@tanstack/pacer";
import { useComposerStore } from "@/stores/composerStore";
import { createDraft as createDraftAction, updateDraft as updateDraftAction } from "@/services/emailActions";
import { buildRawEmail } from "@/utils/emailBuilder";
import { getReplyHeaders } from "@/services/db/messages";
import { useAccountStore } from "@/stores/accountStore";

let unsubscribe: (() => void) | null = null;
let currentAccountId: string | null = null;
/** Content changed since the last save started. */
let dirty = false;
/** Saves run one at a time, so a second save sees the draft id the first one created. */
let inflight: Promise<void> = Promise.resolve();

const DEBOUNCE_MS = 3000;

async function saveDraft(): Promise<void> {
  const state = useComposerStore.getState();
  // Capture the accountId at save time to avoid mismatch if user switches accounts during debounce
  const accountId = currentAccountId;
  if (!state.isOpen || !accountId) return;

  const accounts = useAccountStore.getState().accounts;
  const account = accounts.find((a) => a.id === accountId);
  if (!account) return;

  // Don't save empty drafts
  if (!state.bodyHtml && !state.subject && state.to.length === 0) return;

  dirty = false;
  state.setIsSaving(true);

  try {
    const replyHeaders = await getReplyHeaders(accountId, state.inReplyToMessageId);
    const raw = buildRawEmail({
      from: state.fromEmail ?? account.email,
      to: state.to.length > 0 ? state.to : [""],
      cc: state.cc.length > 0 ? state.cc : undefined,
      bcc: state.bcc.length > 0 ? state.bcc : undefined,
      subject: state.subject,
      htmlBody: state.bodyHtml,
      inReplyTo: replyHeaders.inReplyTo,
      references: replyHeaders.references,
      threadId: state.threadId ?? undefined,
      attachments: state.attachments.length > 0
        ? state.attachments.map((a) => ({
            filename: a.filename,
            mimeType: a.mimeType,
            content: a.content,
          }))
        : undefined,
    });

    // Re-read: an earlier save may have created the draft while this one waited.
    const draftId = useComposerStore.getState().draftId;
    if (draftId) {
      await updateDraftAction(accountId, draftId, raw, state.threadId ?? undefined);
    } else {
      const result = await createDraftAction(accountId, raw, state.threadId ?? undefined);
      if (result.data && typeof result.data === "object" && "draftId" in result.data) {
        useComposerStore.getState().setDraftId((result.data as { draftId: string }).draftId);
      }
    }

    state.setLastSavedAt(Date.now());
  } catch (err) {
    console.error("Failed to auto-save draft:", err);
  } finally {
    state.setIsSaving(false);
  }
}

function queueSave(): Promise<void> {
  inflight = inflight.then(saveDraft, saveDraft);
  return inflight;
}

/** Saves DEBOUNCE_MS after the last content change. */
const saveDebouncer = new Debouncer(() => void queueSave(), { wait: DEBOUNCE_MS });

/**
 * Start watching composerStore changes and auto-saving drafts.
 */
export function startAutoSave(accountId: string): void {
  stopAutoSave();
  currentAccountId = accountId;

  // Subscribe to store changes — trigger debounced save on any field change
  unsubscribe = useComposerStore.subscribe(
    (state, prevState) => {
      if (!state.isOpen) return;
      // Only save when content-relevant fields change
      if (
        state.bodyHtml !== prevState.bodyHtml ||
        state.subject !== prevState.subject ||
        state.to !== prevState.to ||
        state.cc !== prevState.cc ||
        state.bcc !== prevState.bcc ||
        state.attachments !== prevState.attachments ||
        state.fromEmail !== prevState.fromEmail
      ) {
        dirty = true;
        saveDebouncer.maybeExecute();
      }
    },
  );
}

/**
 * Stop auto-saving and clean up.
 */
export function stopAutoSave(): void {
  saveDebouncer.cancel();
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
  currentAccountId = null;
  dirty = false;
}

/** Saves unsaved changes now (call before closing the composer, while it is still open). */
export async function flushAutoSave(): Promise<void> {
  saveDebouncer.cancel();
  if (dirty) await queueSave();
  else await inflight;
}

/** Stops auto-save and waits for a save in progress, so its draft id is known. */
export async function stopAutoSaveAndSettle(): Promise<void> {
  stopAutoSave();
  await inflight;
}
