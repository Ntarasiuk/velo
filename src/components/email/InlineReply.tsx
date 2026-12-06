import { useState, useCallback, useEffect, useRef, type ReactNode } from "react";
import { replyRecipients } from "@/utils/replyRecipients";
import { myAddresses } from "@/services/myAddresses";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { Reply, ReplyAll, Forward, Send, Maximize2, RotateCcw, X, Loader2 } from "lucide-react";
import { Button as UiButton } from "@ui-sdk/react/button";
import { Button } from "@/components/ui/Button";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/SegmentedControl";
import { Tooltip } from "@/components/ui/Tooltip";
import { useAccountStore } from "@/stores/accountStore";
import { useComposerStore } from "@/stores/composerStore";
import { useUIStore } from "@/stores/uiStore";
import { archiveThread } from "@/services/emailActions";
import { scheduleSend } from "@/services/composer/pendingSend";
import { getReplyHeaders } from "@/services/db/messages";
import { getAliasesForAccount, mapDbAlias } from "@/services/db/sendAsAliases";
import { resolveFromAddress } from "@/utils/resolveFromAddress";
import { buildRawEmail } from "@/utils/emailBuilder";
import { upsertContact } from "@/services/db/contacts";
import { getDefaultSignature } from "@/services/db/signatures";
import {
  isAutoDraftEnabled,
  generateAutoDraft,
  regenerateAutoDraft,
  type AutoDraftMode,
} from "@/services/ai/writingStyleService";
import type { DbMessage } from "@/services/db/messages";
import type { Thread } from "@/stores/threadStore";
import { useHotkey } from "@tanstack/react-hotkeys";
import { appHotkeys, firesInInputs, getEffectiveHotkey } from "@/constants/shortcuts";
import { useShortcutStore } from "@/stores/shortcutStore";

type ReplyMode = "reply" | "replyAll" | "forward";

const MODE_OPTIONS: SegmentedOption<ReplyMode>[] = [
  { value: "reply", label: "Reply" },
  { value: "replyAll", label: "Reply All" },
  { value: "forward", label: "Forward" },
];

const NO_REPLY_REASON = "This sender does not accept replies";

function ReplyModeButton({
  label,
  icon,
  onClick,
  disabledReason,
}: {
  label: string;
  icon: ReactNode;
  onClick: () => void;
  disabledReason?: string;
}) {
  // Outlined and taller than the shared Button sizes, so ui-sdk's default button look is reset here.
  const button = (
    <UiButton
      onClick={onClick}
      disabled={disabledReason !== undefined}
      focusableWhenDisabled
      className="h-7 flex items-center gap-1.5 px-3 text-[12px] font-medium text-text-secondary border-0 rounded-md bg-bg-tertiary hover:bg-bg-hover hover:text-text-primary transition-colors duration-150 ease-out data-disabled:opacity-40 data-disabled:cursor-not-allowed data-disabled:hover:bg-transparent data-disabled:hover:text-text-secondary"
    >
      {icon}
      {label}
    </UiButton>
  );
  if (!disabledReason) return button;
  return (
    <Tooltip content={disabledReason} type="description">
      {button}
    </Tooltip>
  );
}

interface InlineReplyProps {
  thread: Thread;
  messages: DbMessage[];
  accountId: string;
  noReply?: boolean;
  onSent: () => void;
}

export function InlineReply({ thread, messages, accountId, noReply, onSent }: InlineReplyProps) {
  const [mode, setMode] = useState<ReplyMode | null>(null);
  const [sending, setSending] = useState(false);
  const [signatureHtml, setSignatureHtml] = useState("");
  const [autoDraftLoading, setAutoDraftLoading] = useState(false);
  const [hasAutoDraft, setHasAutoDraft] = useState(false);
  const accounts = useAccountStore((s) => s.accounts);
  const activeAccount = accounts.find((a) => a.id === accountId);
  const openComposer = useComposerStore((s) => s.openComposer);
  const containerRef = useRef<HTMLDivElement>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoDraftAbortRef = useRef(false);

  const lastMessage = messages[messages.length - 1];
  // In a merged conversation the newest message may sit in another mailbox thread; a reply belongs to that one.
  const replyThreadId = lastMessage?.thread_id ?? thread.id;

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: false, link: { openOnClick: false } }),
      Placeholder.configure({
        placeholder: "Write your reply...",
      }),
    ],
    content: "",
    editorProps: {
      attributes: {
        class: "prose prose-sm max-w-none px-4 py-3 min-h-[96px] max-h-[240px] overflow-y-auto focus:outline-none text-text-primary text-[13px] leading-[1.55]",
      },
    },
  });

  const loadAutoDraft = useCallback(async (draftMode: AutoDraftMode) => {
    if (!editor) return;
    autoDraftAbortRef.current = false;
    setAutoDraftLoading(true);
    try {
      const enabled = await isAutoDraftEnabled();
      if (!enabled || autoDraftAbortRef.current) return;

      const draft = await generateAutoDraft(thread.id, accountId, messages, draftMode);
      if (autoDraftAbortRef.current || !draft) return;

      // Only set content if the editor is still empty (user hasn't typed)
      if (editor.isEmpty) {
        editor.commands.setContent(draft);
        setHasAutoDraft(true);
      }
    } catch (err) {
      console.warn("Auto-draft generation failed:", err);
    } finally {
      setAutoDraftLoading(false);
    }
  }, [editor, thread.id, accountId, messages]);

  const activateMode = useCallback((newMode: ReplyMode) => {
    setMode(newMode);
    setHasAutoDraft(false);
    autoDraftAbortRef.current = true; // Cancel any in-flight draft
    if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
    focusTimerRef.current = setTimeout(() => editor?.commands.focus(), 50);

    // Trigger auto-draft for reply/replyAll (not forward)
    if (newMode === "reply" || newMode === "replyAll") {
      loadAutoDraft(newMode);
    }
  }, [editor, loadAutoDraft]);

  // Load default signature
  useEffect(() => {
    getDefaultSignature(accountId).then((sig) => {
      if (sig) setSignatureHtml(sig.body_html);
    });
  }, [accountId]);

  // Listen for inline reply events from keyboard shortcuts
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as { mode: ReplyMode } | undefined;
      if (detail?.mode) {
        activateMode(detail.mode);
      }
    };
    window.addEventListener("velo-inline-reply", handler);
    return () => window.removeEventListener("velo-inline-reply", handler);
  }, [activateMode]);

  // Scroll into view when activated
  useEffect(() => {
    if (mode && containerRef.current) {
      containerRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [mode]);

  const getRecipients = useCallback((): { to: string[]; cc: string[] } => {
    if (!lastMessage) return { to: [], cc: [] };

    if (mode === "forward") return { to: [], cc: [] };

    return replyRecipients(lastMessage, myAddresses(), mode === "replyAll");
  }, [lastMessage, mode]);

  const getSubject = useCallback((): string => {
    const sub = lastMessage?.subject ?? "";
    if (mode === "forward") return sub.startsWith("Fwd:") ? sub : `Fwd: ${sub}`;
    return sub.startsWith("Re:") ? sub : `Re: ${sub}`;
  }, [lastMessage, mode]);

  const handleExpandToComposer = useCallback(() => {
    if (!editor || !lastMessage) return;
    const { to, cc } = getRecipients();
    const bodyHtml = editor.getHTML();

    openComposer({
      mode: mode === "forward" ? "forward" : mode === "replyAll" ? "replyAll" : "reply",
      to,
      cc,
      subject: getSubject(),
      bodyHtml,
      threadId: replyThreadId,
      inReplyToMessageId: lastMessage.id,
    });

    // Reset inline state
    editor.commands.setContent("");
    setMode(null);
  }, [editor, lastMessage, getRecipients, getSubject, mode, replyThreadId, openComposer]);

  const handleSend = useCallback(async () => {
    if (!activeAccount || !editor || sending) return;
    const { to, cc } = getRecipients();
    // Forward has no recipient field here: finish it in the full composer.
    if (mode === "forward") {
      handleExpandToComposer();
      return;
    }
    if (to.length === 0) return;

    setSending(true);
    try {
      const editorHtml = editor.getHTML();
      let html = editorHtml;
      if (signatureHtml) {
        html += `<div style="margin-top:16px;border-top:1px solid #e5e5e5;padding-top:12px">${signatureHtml}</div>`;
      }

      // Send from the alias the message was addressed to.
      const aliases = (await getAliasesForAccount(accountId)).map(mapDbAlias);
      const alias = resolveFromAddress(aliases, lastMessage?.to_addresses ?? null, lastMessage?.cc_addresses ?? null);
      const from = alias?.email ?? activeAccount.email;
      const replyHeaders = await getReplyHeaders(accountId, lastMessage?.id);
      const subject = getSubject();
      const composerMode = mode === "replyAll" ? "replyAll" : "reply";
      const inReplyToMessageId = lastMessage?.id ?? null;

      const raw = buildRawEmail({
        from,
        to,
        cc: cc.length > 0 ? cc : undefined,
        subject,
        htmlBody: html,
        inReplyTo: replyHeaders.inReplyTo,
        references: replyHeaders.references,
        threadId: replyThreadId,
      });

      await scheduleSend({
        accountId,
        raw,
        threadId: replyThreadId,
        // Undo or a failed send puts the reply in the full composer rather than losing it.
        restore: () => {
          const store = useComposerStore.getState();
          if (useAccountStore.getState().activeAccountId !== accountId) {
            useAccountStore.getState().setActiveAccount(accountId);
          }
          store.openComposer({
            mode: composerMode,
            to,
            cc,
            subject,
            bodyHtml: editorHtml,
            threadId: replyThreadId,
            inReplyToMessageId,
          });
          store.setFromEmail(from);
        },
        onSent: async () => {
          // Send & archive: remove from inbox if enabled
          if (useUIStore.getState().sendAndArchive) {
            try { await archiveThread(accountId, thread.id, []); } catch { /* ignore */ }
          }
          for (const addr of [...to, ...cc]) {
            await upsertContact(addr, null);
          }
        },
      });

      // Reset state
      editor.commands.setContent("");
      setMode(null);
      onSent();
    } catch (err) {
      console.error("Failed to send:", err);
    } finally {
      setSending(false);
    }
  }, [activeAccount, editor, sending, getRecipients, getSubject, signatureHtml, lastMessage, thread.id, replyThreadId, accountId, mode, onSent, handleExpandToComposer]);


  const handleRegenerateDraft = useCallback(async () => {
    if (!editor || !mode || mode === "forward") return;
    autoDraftAbortRef.current = false;
    setAutoDraftLoading(true);
    try {
      const draft = await regenerateAutoDraft(thread.id, accountId, messages, mode);
      if (autoDraftAbortRef.current || !draft) return;
      editor.commands.setContent(draft);
      setHasAutoDraft(true);
    } catch (err) {
      console.warn("Auto-draft regeneration failed:", err);
    } finally {
      setAutoDraftLoading(false);
    }
  }, [editor, mode, thread.id, accountId, messages]);

  const handleClearDraft = useCallback(() => {
    if (!editor) return;
    editor.commands.setContent("");
    setHasAutoDraft(false);
    editor.commands.focus();
  }, [editor]);

  // Abort auto-draft on user typing
  useEffect(() => {
    if (!editor) return;
    const onUpdate = () => {
      if (autoDraftLoading) {
        autoDraftAbortRef.current = true;
      }
    };
    editor.on("update", onUpdate);
    return () => { editor.off("update", onUpdate); };
  }, [editor, autoDraftLoading]);

  // Cleanup focus timer on unmount
  useEffect(() => {
    return () => {
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
      autoDraftAbortRef.current = true;
    };
  }, []);

  // Send with the "Send email" shortcut (Cmd/Ctrl+Enter) and close with Escape, even from the editor.
  const closeReply = useCallback(() => {
    editor?.commands.setContent("");
    setMode(null);
    setHasAutoDraft(false);
    autoDraftAbortRef.current = true;
  }, [editor]);
  const sendReply = useCallback(() => void handleSend(), [handleSend]);
  const replyOpen = mode !== null;
  // Sends from the editor only when bound to a Cmd/Ctrl combo, so a plain key never eats typing.
  const sendFromEditor = useShortcutStore((s) => {
    const hotkey = getEffectiveHotkey("app.send", s.customHotkeys);
    return hotkey !== null && firesInInputs(hotkey);
  });
  useHotkey(appHotkeys["app.send"], sendReply, { enabled: replyOpen, ignoreInputs: !sendFromEditor });
  useHotkey("Escape", closeReply, { enabled: replyOpen, ignoreInputs: false, conflictBehavior: "allow" });

  if (!lastMessage) return null;

  // Collapsed state — show reply buttons
  if (!mode) {
    return (
      <div ref={containerRef} className="mx-auto w-full max-w-[880px] px-8 pt-5 pb-8 flex items-center gap-2">
        <ReplyModeButton
          label="Reply"
          icon={<Reply className="size-3.5" />}
          onClick={() => activateMode("reply")}
          disabledReason={noReply ? NO_REPLY_REASON : undefined}
        />
        <ReplyModeButton
          label="Reply All"
          icon={<ReplyAll className="size-3.5" />}
          onClick={() => activateMode("replyAll")}
          disabledReason={noReply ? NO_REPLY_REASON : undefined}
        />
        <ReplyModeButton
          label="Forward"
          icon={<Forward className="size-3.5" />}
          onClick={() => activateMode("forward")}
        />
      </div>
    );
  }

  // Expanded state — editor visible
  const { to } = getRecipients();
  const modeLabel = mode === "reply" ? "Reply" : mode === "replyAll" ? "Reply All" : "Forward";

  return (
    <div ref={containerRef} className="mx-auto w-full max-w-[880px] px-8 pt-5 pb-8">
    <div className="border border-border-primary rounded-xl overflow-hidden bg-bg-primary shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border-secondary">
        <div className="flex items-center gap-2">
          <SegmentedControl
            aria-label="Reply mode"
            options={MODE_OPTIONS}
            value={mode}
            onValueChange={setMode}
          />
          {to.length > 0 && (
            <span className="text-[12px] text-text-tertiary truncate max-w-[240px]">
              to {to.join(", ")}
            </span>
          )}
        </div>
        <Button variant="ghost" size="xs" onClick={() => setMode(null)}>
          Cancel
        </Button>
      </div>

      {/* Editor */}
      <div className="relative">
        <EditorContent editor={editor} />
        {autoDraftLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-bg-primary/60 backdrop-blur-[1px]">
            <div className="flex items-center gap-2 text-[12px] text-text-secondary">
              <Loader2 size={14} className="animate-spin" />
              Generating draft...
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between px-3 py-2">
        <div className="flex items-center gap-1">
          <Tooltip content="Expand to full composer">
            <Button variant="ghost" size="xs" onClick={handleExpandToComposer} icon={<Maximize2 className="size-3" />}>
              Expand
            </Button>
          </Tooltip>
          {hasAutoDraft && mode !== "forward" && (
            <>
              <Tooltip content="Regenerate AI draft">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={handleRegenerateDraft}
                  disabled={autoDraftLoading}
                  icon={<RotateCcw className="size-[11px]" />}
                >
                  Regenerate
                </Button>
              </Tooltip>
              <Tooltip content="Clear AI draft">
                <Button variant="ghost" size="xs" onClick={handleClearDraft} icon={<X className="size-[11px]" />}>
                  Clear
                </Button>
              </Tooltip>
            </>
          )}
        </div>
        <Button
          variant="primary"
          onClick={handleSend}
          disabled={sending || (to.length === 0 && mode !== "forward")}
          icon={<Send className="size-3.5" />}
          className="h-7 px-3 text-[13px]"
        >
          {modeLabel}
        </Button>
      </div>
    </div>
    </div>
  );
}
