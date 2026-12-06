import { useCallback, useEffect, useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Image from "@tiptap/extension-image";
import { Clock, Maximize2, Minimize2, ExternalLink, Paperclip, Send, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Modal } from "@/components/ui/Modal";
import { TextField } from "@/components/ui/TextField";
import { AddressInput } from "./AddressInput";
import { EditorToolbar } from "./EditorToolbar";
import { AiAssistPanel } from "./AiAssistPanel";
import { AttachmentPicker } from "./AttachmentPicker";
import { ScheduleSendDialog } from "./ScheduleSendDialog";
import { SignatureSelector } from "./SignatureSelector";
import { TemplatePicker } from "./TemplatePicker";
import { FromSelector } from "./FromSelector";
import { useComposerStore } from "@/stores/composerStore";
import { useAccountStore } from "@/stores/accountStore";
import { useUIStore } from "@/stores/uiStore";
import { archiveThread, deleteDraft as deleteDraftAction } from "@/services/emailActions";
import { scheduleSend } from "@/services/composer/pendingSend";
import { buildRawEmail } from "@/utils/emailBuilder";
import { upsertContact } from "@/services/db/contacts";
import { getMessageAddressing, getReplyHeaders } from "@/services/db/messages";
import { insertScheduledEmail } from "@/services/db/scheduledEmails";
import { getDefaultSignature } from "@/services/db/signatures";
import { getAliasesForAccount, mapDbAlias, type SendAsAlias } from "@/services/db/sendAsAliases";
import { resolveFromAddress } from "@/utils/resolveFromAddress";
import { flushAutoSave, startAutoSave, stopAutoSave, stopAutoSaveAndSettle } from "@/services/composer/draftAutoSave";
import { getTemplatesForAccount, type DbTemplate } from "@/services/db/templates";
import { readFileAsBase64 } from "@/utils/fileUtils";
import { interpolateVariables } from "@/utils/templateVariables";
import { sanitizeHtml } from "@/utils/sanitize";
import { isHotkeySequence, matchesKeyboardEvent, useDefaultHotkeysOptions } from "@tanstack/react-hotkeys";
import { firesInInputs, getEffectiveHotkey } from "@/constants/shortcuts";
import { useShortcutStore } from "@/stores/shortcutStore";

export function Composer() {
  // Individual selectors — only re-render when each specific value changes
  const isOpen = useComposerStore((s) => s.isOpen);
  const mode = useComposerStore((s) => s.mode);
  const to = useComposerStore((s) => s.to);
  const cc = useComposerStore((s) => s.cc);
  const bcc = useComposerStore((s) => s.bcc);
  const subject = useComposerStore((s) => s.subject);
  const showCcBcc = useComposerStore((s) => s.showCcBcc);
  const fromEmail = useComposerStore((s) => s.fromEmail);
  const viewMode = useComposerStore((s) => s.viewMode);
  const signatureHtml = useComposerStore((s) => s.signatureHtml);
  const isSaving = useComposerStore((s) => s.isSaving);
  const lastSavedAt = useComposerStore((s) => s.lastSavedAt);
  // Note: bodyHtml intentionally NOT subscribed — TipTap manages its own editor state.
  // Subscribing would cause full re-renders on every keystroke.
  const closeComposer = useComposerStore((s) => s.closeComposer);
  const setTo = useComposerStore((s) => s.setTo);
  const setCc = useComposerStore((s) => s.setCc);
  const setBcc = useComposerStore((s) => s.setBcc);
  const setSubject = useComposerStore((s) => s.setSubject);
  const setShowCcBcc = useComposerStore((s) => s.setShowCcBcc);
  const setFromEmail = useComposerStore((s) => s.setFromEmail);
  const setViewMode = useComposerStore((s) => s.setViewMode);
  const addAttachment = useComposerStore((s) => s.addAttachment);

  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const accounts = useAccountStore((s) => s.accounts);
  const activeAccount = accounts.find((a) => a.id === activeAccountId);
  const sendingRef = useRef(false);
  const [showSchedule, setShowSchedule] = useState(false);
  const [showAiAssist, setShowAiAssist] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [aliases, setAliases] = useState<SendAsAlias[]>([]);
  const templateShortcutsRef = useRef<DbTemplate[]>([]);
  const dragCounterRef = useRef(0);

  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false },
      }),
      Placeholder.configure({
        placeholder: "Write your message...",
      }),
      Image.configure({
        inline: true,
        allowBase64: true,
      }),
    ],
    content: useComposerStore.getState().bodyHtml,
    onUpdate: ({ editor: ed }) => {
      useComposerStore.getState().setBodyHtml(ed.getHTML());

      // Check for template shortcut triggers
      const templates = templateShortcutsRef.current;
      if (templates.length === 0) return;

      const text = ed.state.doc.textContent;
      for (const tmpl of templates) {
        if (!tmpl.shortcut) continue;
        if (text.endsWith(tmpl.shortcut)) {
          // Delete the shortcut text and insert template body with variables resolved
          const { from } = ed.state.selection;
          const deleteFrom = from - tmpl.shortcut.length;
          if (deleteFrom >= 0) {
            const state = useComposerStore.getState();
            const account = useAccountStore.getState().accounts.find(
              (a) => a.id === useAccountStore.getState().activeAccountId,
            );
            interpolateVariables(tmpl.body_html, {
              recipientEmail: state.to[0],
              senderEmail: account?.email,
              senderName: account?.displayName ?? undefined,
              subject: state.subject || undefined,
            }).then((resolved) => {
              ed.chain()
                .deleteRange({ from: deleteFrom, to: from })
                .insertContent(resolved)
                .run();
            });
            if (tmpl.subject && !state.subject) {
              setSubject(tmpl.subject);
            }
          }
          break;
        }
      }
    },
    editorProps: {
      attributes: {
        class:
          "prose max-w-none px-5 py-4 min-h-40 focus:outline-none",
      },
      handleKeyDown: (_view, event) => {
        // Mod-Enter sends; returning true keeps StarterKit's hard break from inserting a line first.
        return event.key === "Enter" && (event.ctrlKey || event.metaKey);
      },
      handleDrop: (_view, event) => {
        // Prevent TipTap from handling file drops as inline content.
        // Returning true stops TipTap's Image extension from intercepting the drop,
        // allowing the event to bubble up to the composer's onDrop for attachment handling.
        if (event.dataTransfer?.files?.length) {
          return true;
        }
        return false;
      },
    },
  });

  // Load signature, aliases, and templates in parallel when composer opens
  useEffect(() => {
    if (!isOpen || !activeAccountId) return;
    let cancelled = false;

    const replyRef = useComposerStore.getState().inReplyToMessageId;
    Promise.all([
      getDefaultSignature(activeAccountId),
      getAliasesForAccount(activeAccountId),
      getTemplatesForAccount(activeAccountId),
      replyRef ? getMessageAddressing(activeAccountId, replyRef).catch(() => null) : Promise.resolve(null),
    ]).then(([sig, dbAliases, templates, original]) => {
      if (cancelled) return;
      const store = useComposerStore.getState();

      // Signature
      if (sig) {
        store.setSignatureHtml(sig.body_html);
        store.setSignatureId(sig.id);
      }

      // Aliases + fromEmail resolution
      const mapped = dbAliases.map(mapDbAlias);
      setAliases(mapped);
      if (!store.fromEmail && mapped.length > 0) {
        if (store.mode === "reply" || store.mode === "replyAll" || store.mode === "forward") {
          // The alias the original was sent to, not the reply's own recipients.
          const resolved = resolveFromAddress(mapped, original?.to ?? null, original?.cc ?? null);
          if (resolved) store.setFromEmail(resolved.email);
        } else {
          const defaultAlias = mapped.find((a) => a.isDefault) ?? mapped.find((a) => a.isPrimary) ?? mapped[0];
          if (defaultAlias) store.setFromEmail(defaultAlias.email);
        }
      }

      // Templates
      templateShortcutsRef.current = templates.filter((t) => t.shortcut);
    });

    return () => { cancelled = true; };
  }, [isOpen, activeAccountId]);

  // The editor outlives each open: load the body this open was given (reply quote, draft, restore).
  const openSeq = useComposerStore((s) => s.openSeq);
  useEffect(() => {
    if (!editor || openSeq === 0) return;
    editor.commands.setContent(useComposerStore.getState().bodyHtml || "");
  }, [editor, openSeq]);

  // Start/stop draft auto-save
  useEffect(() => {
    if (!isOpen || !activeAccountId) return;
    startAutoSave(activeAccountId);
    return () => { stopAutoSave(); };
  }, [isOpen, activeAccountId]);

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current++;
    if (e.dataTransfer.types.includes("Files")) {
      setIsDragging(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current--;
    if (dragCounterRef.current === 0) {
      setIsDragging(false);
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
  }, []);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDragging(false);

    const files = e.dataTransfer.files;
    if (!files || files.length === 0) return;

    for (const file of Array.from(files)) {
      const content = await readFileAsBase64(file);
      addAttachment({
        id: crypto.randomUUID(),
        file,
        filename: file.name,
        mimeType: file.type || "application/octet-stream",
        size: file.size,
        content,
      });
    }
  }, [addAttachment]);

  const getFullHtml = useCallback(() => {
    const editorHtml = editor?.getHTML() ?? "";
    if (!signatureHtml) return editorHtml;
    return `${editorHtml}<div style="margin-top:16px;border-top:1px solid #e5e5e5;padding-top:12px">${sanitizeHtml(signatureHtml)}</div>`;
  }, [editor, signatureHtml]);

  const handleSend = useCallback(async () => {
    if (!activeAccountId || !activeAccount || sendingRef.current) return;
    if (useComposerStore.getState().to.length === 0) return;

    sendingRef.current = true;
    try {
      // Wait for a draft save in flight so its draft id is known and deleted after sending.
      await stopAutoSaveAndSettle();
      const state = useComposerStore.getState();
      const accountId = activeAccountId;
      const editorHtml = editor?.getHTML() ?? state.bodyHtml;
      const html = getFullHtml();
      const senderEmail = state.fromEmail ?? activeAccount.email;
      const replyHeaders = await getReplyHeaders(accountId, state.inReplyToMessageId);
      const raw = buildRawEmail({
        from: senderEmail,
        to: state.to,
        cc: state.cc.length > 0 ? state.cc : undefined,
        bcc: state.bcc.length > 0 ? state.bcc : undefined,
        subject: state.subject,
        htmlBody: html,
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
      const snapshot = {
        mode: state.mode,
        to: state.to,
        cc: state.cc,
        bcc: state.bcc,
        subject: state.subject,
        threadId: state.threadId,
        inReplyToMessageId: state.inReplyToMessageId,
        draftId: state.draftId,
        fromEmail: state.fromEmail,
        attachments: state.attachments,
      };

      await scheduleSend({
        accountId,
        raw,
        threadId: snapshot.threadId ?? undefined,
        restore: () => {
          const store = useComposerStore.getState();
          if (useAccountStore.getState().activeAccountId !== accountId) {
            useAccountStore.getState().setActiveAccount(accountId);
          }
          store.openComposer({ ...snapshot, bodyHtml: editorHtml });
          if (snapshot.fromEmail) store.setFromEmail(snapshot.fromEmail);
          for (const a of snapshot.attachments) store.addAttachment(a);
        },
        onSent: async () => {
          if (snapshot.draftId) {
            try { await deleteDraftAction(accountId, snapshot.draftId); } catch { /* ignore */ }
          }
          // Send & archive: remove from inbox if replying to a thread
          if (useUIStore.getState().sendAndArchive && snapshot.threadId) {
            try { await archiveThread(accountId, snapshot.threadId, []); } catch { /* ignore */ }
          }
          for (const addr of [...snapshot.to, ...snapshot.cc, ...snapshot.bcc]) {
            await upsertContact(addr, null);
          }
        },
      });
      closeComposer();
    } finally {
      sendingRef.current = false;
    }
  }, [activeAccountId, activeAccount, closeComposer, getFullHtml, editor]);

  const handleSchedule = useCallback(async (scheduledAt: number) => {
    if (!activeAccountId || !activeAccount) return;
    const state = useComposerStore.getState();
    if (state.to.length === 0) return;

    const html = getFullHtml();

    const attachmentData = state.attachments.length > 0
      ? JSON.stringify(state.attachments.map((a) => ({
          filename: a.filename,
          mimeType: a.mimeType,
          content: a.content,
        })))
      : null;

    await insertScheduledEmail({
      accountId: activeAccountId,
      toAddresses: state.to.join(", "),
      ccAddresses: state.cc.length > 0 ? state.cc.join(", ") : null,
      bccAddresses: state.bcc.length > 0 ? state.bcc.join(", ") : null,
      subject: state.subject,
      bodyHtml: html,
      replyToMessageId: state.inReplyToMessageId,
      threadId: state.threadId,
      scheduledAt,
      signatureId: null,
    });

    // Store attachment data if present
    if (attachmentData) {
      // The insertScheduledEmail doesn't have an attachmentPaths param,
      // so we update it separately via the existing column
      const { getDb } = await import("@/services/db/connection");
      const db = await getDb();
      // Get the most recently inserted scheduled email for this account
      const rows = await db.select<{ id: string }[]>(
        "SELECT id FROM scheduled_emails WHERE account_id = $1 ORDER BY created_at DESC LIMIT 1",
        [activeAccountId],
      );
      if (rows[0]) {
        await db.execute(
          "UPDATE scheduled_emails SET attachment_paths = $1 WHERE id = $2",
          [attachmentData, rows[0].id],
        );
      }
    }

    await stopAutoSaveAndSettle();
    // Delete the draft if exists
    const scheduledDraftId = useComposerStore.getState().draftId;
    if (scheduledDraftId) {
      try {
        await deleteDraftAction(activeAccountId, scheduledDraftId);
      } catch { /* ignore */ }
    }

    setShowSchedule(false);
    closeComposer();
  }, [activeAccountId, activeAccount, closeComposer, getFullHtml]);

  const handleClose = useCallback(async () => {
    // Save the last few seconds of typing before the store is cleared.
    try { await flushAutoSave(); } catch { /* ignore */ }
    closeComposer();
  }, [closeComposer]);

  const handleDiscard = useCallback(async () => {
    await stopAutoSaveAndSettle();
    // Delete the draft if it was saved
    const currentDraftId = useComposerStore.getState().draftId;
    if (currentDraftId && activeAccountId) {
      try {
        await deleteDraftAction(activeAccountId, currentDraftId);
      } catch { /* ignore */ }
    }
    closeComposer();
  }, [activeAccountId, closeComposer]);

  const handlePopOutComposer = useCallback(async () => {
    try {
      const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
      await stopAutoSaveAndSettle();
      const state = useComposerStore.getState();
      const params = new URLSearchParams();
      params.set("compose", "true");
      if (activeAccountId) params.set("accountId", activeAccountId);
      params.set("mode", state.mode);
      if (state.to.length > 0) params.set("to", state.to.join(","));
      if (state.cc.length > 0) params.set("cc", state.cc.join(","));
      if (state.bcc.length > 0) params.set("bcc", state.bcc.join(","));
      if (state.subject) params.set("subject", state.subject);
      if (state.threadId) params.set("threadId", state.threadId);
      if (state.inReplyToMessageId) params.set("inReplyToMessageId", state.inReplyToMessageId);
      if (state.draftId) params.set("draftId", state.draftId);
      if (state.fromEmail) params.set("fromEmail", state.fromEmail);
      // Encode body as base64 to safely pass HTML
      const bodyHtml = editor?.getHTML() ?? "";
      if (bodyHtml) params.set("body", btoa(unescape(encodeURIComponent(bodyHtml))));

      const windowLabel = `compose-${Date.now()}`;
      const existing = await WebviewWindow.getByLabel(windowLabel);
      if (existing) {
        await existing.setFocus();
        return;
      }
      if (state.attachments.length > 0) {
        const { stashForWindow } = await import("@/services/composer/composerHandoff");
        await stashForWindow(windowLabel, state.attachments);
        params.set("handoff", "1");
      }

      new WebviewWindow(windowLabel, {
        url: `index.html?${params.toString()}`,
        title: state.subject || "New Message",
        width: 700,
        height: 650,
        center: true,
      });

      closeComposer();
    } catch (err) {
      console.error("Failed to pop out composer:", err);
    }
  }, [editor, closeComposer, activeAccountId]);

  const isFullpage = viewMode === "fullpage";

  const modeLabel =
    mode === "reply"
      ? "Reply"
      : mode === "replyAll"
        ? "Reply All"
        : mode === "forward"
          ? "Forward"
          : "New Message";

  const savedLabel = isSaving
    ? "Saving..."
    : lastSavedAt
      ? "Draft saved"
      : null;

  // The modal keeps keys from reaching document-level hotkeys, so match "Send email" here.
  const sendHotkey = useShortcutStore((s) => getEffectiveHotkey("app.send", s.customHotkeys));
  const { platform } = useDefaultHotkeysOptions();
  const handlePanelKeyDown = useCallback((e: React.KeyboardEvent) => {
    // Only a Cmd/Ctrl combo: every field here takes typing.
    if (sendHotkey && !isHotkeySequence(sendHotkey) && firesInInputs(sendHotkey) && matchesKeyboardEvent(e.nativeEvent, sendHotkey, platform)) {
      e.preventDefault();
      handleSend();
      return;
    }
    // Escape inside a text field used to do nothing; keep it from closing the composer and its unsaved draft.
    if (e.key === "Escape") {
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) {
        e.stopPropagation();
      }
    }
  }, [handleSend, sendHotkey, platform]);

  const toggleViewMode = useCallback(
    () => setViewMode(isFullpage ? "modal" : "fullpage"),
    [isFullpage, setViewMode],
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={modeLabel}
      width={isFullpage ? "w-[min(64rem,calc(100%-2rem))]" : "w-[min(42rem,calc(100%-2rem))]"}
      panelClassName={`overflow-hidden ${
        isFullpage ? "h-[calc(100dvh-2rem)] max-h-none" : "h-[min(40rem,85vh)]"
      } ${isDragging ? "ring-2 ring-accent ring-inset" : ""}`}
      renderHeader={
        <div className="flex items-center justify-between pl-5 pr-2 h-11 border-b border-border-secondary shrink-0">
          <span className="text-[13px] font-semibold text-text-primary">
            {modeLabel}
          </span>
          <div className="flex items-center gap-0.5">
            <IconButton
              label={isFullpage ? "Collapse" : "Expand"}
              icon={isFullpage ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
              size="xs"
              onClick={toggleViewMode}
            />
            <IconButton
              label="Open in new window"
              icon={<ExternalLink className="size-3.5" />}
              size="xs"
              onClick={handlePopOutComposer}
            />
            <IconButton
              label="Close"
              icon={<X className="size-4" />}
              size="xs"
              onClick={handleClose}
            />
          </div>
        </div>
      }
    >
      <div
        className="relative flex flex-col flex-1 min-h-0"
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onKeyDown={handlePanelKeyDown}
      >
        {isDragging && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-accent/8 rounded-b-2xl pointer-events-none">
            <span className="text-[13px] font-medium text-accent">Drop files to attach</span>
          </div>
        )}

        {/* Fields: borderless rows, one label column, hairlines inset to the content */}
        <div className="shrink-0 pt-1 [&>*]:min-h-9 [&>*]:ml-3 [&>*]:mr-4 [&>*]:border-b [&>*]:border-border-secondary">
          <FromSelector
            aliases={aliases}
            selectedEmail={fromEmail ?? activeAccount?.email ?? ""}
            onChange={(alias) => setFromEmail(alias.email)}
          />
          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <AddressInput label="To" addresses={to} onChange={setTo} />
            </div>
            {!showCcBcc && (
              <Button variant="ghost" size="xs" onClick={() => setShowCcBcc(true)} className="mt-1.5 shrink-0 font-normal">
                Cc / Bcc
              </Button>
            )}
          </div>
          {showCcBcc && (
            <>
              <div><AddressInput label="Cc" addresses={cc} onChange={setCc} /></div>
              <div><AddressInput label="Bcc" addresses={bcc} onChange={setBcc} /></div>
            </>
          )}
          <div className="flex items-center gap-2">
            <span className="inline-flex h-9 w-14 shrink-0 items-center justify-end pr-0.5 text-[12px] text-text-tertiary">Subject</span>
            <TextField
              aria-label="Subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="flex-1"
              inputClassName="h-auto px-0 py-0 border-0 bg-transparent text-[13px] font-medium focus:ring-0!"
            />
          </div>
        </div>

        {/* AI Assist Panel */}
        {showAiAssist && (
          <AiAssistPanel
            editor={editor}
            isReplyMode={mode === "reply" || mode === "replyAll"}
          />
        )}

        {/* Editor */}
        <div className="flex-1 min-h-0 overflow-y-auto" onClick={() => editor?.commands.focus()}>
          <EditorContent editor={editor} />
          {signatureHtml && (
            <div
              className="mx-5 py-3 border-t border-border-secondary text-[12px] text-text-tertiary"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(signatureHtml) }}
            />
          )}
        </div>

        <AttachmentPicker inputRef={attachInputRef} />

        <div className="shrink-0 border-t border-border-secondary">
          <EditorToolbar
            editor={editor}
            onToggleAiAssist={() => setShowAiAssist(!showAiAssist)}
            aiAssistOpen={showAiAssist}
          />
        </div>

        {/* Footer */}
        <div className="flex items-center gap-1 pl-4 pr-3 pb-3 pt-1 shrink-0">
          <div className="flex items-center mr-2">
            <Button
              variant="primary"
              size="sm"
              icon={<Send className="size-3.5 -ml-0.5" strokeWidth={2.25} />}
              onClick={handleSend}
              disabled={to.length === 0}
              className="pl-3! pr-3.5! rounded-r-none"
            >
              Send
            </Button>
            <IconButton
              label="Schedule send"
              variant="primary"
              size="sm"
              icon={<Clock className="size-3.5" />}
              onClick={() => setShowSchedule(true)}
              disabled={to.length === 0}
              className="w-6 rounded-l-none shadow-[inset_0.5px_0_0_rgb(255_255_255/0.3)]!"
            />
          </div>
          <IconButton label="Attach files" icon={<Paperclip className="size-4" />} onClick={() => attachInputRef.current?.click()} />
          <SignatureSelector />
          <TemplatePicker editor={editor} />
          {savedLabel && (
            <span className={`ml-1 text-[11px] text-text-tertiary ${isSaving ? "animate-pulse" : ""}`}>
              {savedLabel}
            </span>
          )}
          <div className="flex-1" />
          <IconButton label="Discard draft" icon={<Trash2 className="size-4" />} onClick={handleDiscard} />
        </div>
      </div>

      {showSchedule && (
        <ScheduleSendDialog
          onSchedule={handleSchedule}
          onClose={() => setShowSchedule(false)}
        />
      )}
    </Modal>
  );
}
