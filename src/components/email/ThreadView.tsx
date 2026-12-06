import { useEffect, useState, useRef, useCallback } from "react";
import { replyRecipients } from "@/utils/replyRecipients";
import { myAddresses } from "@/services/myAddresses";
import { MessageItem } from "./MessageItem";
import { ActionBar } from "./ActionBar";
import { getMessagesForThread, type DbMessage } from "@/services/db/messages";
import { useAccountStore } from "@/stores/accountStore";
import { useUIStore } from "@/stores/uiStore";
import { useThreadStore, type Thread } from "@/stores/threadStore";
import { useComposerStore } from "@/stores/composerStore";
import { useContextMenuStore } from "@/stores/contextMenuStore";
import { markThreadRead } from "@/services/emailActions";
import { recordSignal, runAsSync } from "@/services/signals";
import { getSetting } from "@/services/db/settings";
import { getAllowlistedSenders } from "@/services/db/imageAllowlist";
import { VolumeX } from "lucide-react";
import { escapeHtml, sanitizeHtml } from "@/utils/sanitize";
import { isNoReplyAddress } from "@/utils/noReply";
import { ThreadSummary } from "./ThreadSummary";
import { TriageBar } from "./TriageBar";
import { SmartReplySuggestions } from "./SmartReplySuggestions";
import { InlineReply } from "./InlineReply";
import { ContactSidebar } from "./ContactSidebar";
import { TaskSidebar } from "@/components/tasks/TaskSidebar";
import { AiTaskExtractDialog } from "@/components/tasks/AiTaskExtractDialog";
import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { MessageSkeleton } from "@/components/ui/Skeleton";
import { RawMessageModal } from "./RawMessageModal";
import { ThreadNotes } from "@/components/hey/ThreadNotes";
import { IconButton } from "@/components/ui/IconButton";
import { PencilLine, NotebookPen, CornerUpLeft, SquareStack, BellPlus, StickyNote, Split } from "lucide-react";
import { Select, type SelectOption } from "@/components/ui/Select";
import { getWorkflows } from "@/services/db/workflows";
import { promptText } from "@/stores/promptStore";
import { threadTitle } from "@/utils/threadTitle";
import { renameThread, setPile, setThreadNotify, setStickyNote, setStage, unmergeThread, EXTRAS_CHANGED } from "@/services/threadExtrasActions";
import { Tooltip } from "@/components/ui/Tooltip";
import { useHotkey } from "@tanstack/react-hotkeys";
import { appHotkeys } from "@/constants/shortcuts";

interface ThreadViewProps {
  thread: Thread;
}

async function handlePopOut(thread: Thread) {
  try {
    const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const windowLabel = `thread-${thread.id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
    const url = `index.html?thread=${encodeURIComponent(thread.id)}&account=${encodeURIComponent(thread.accountId)}`;

    // Check if window already exists
    const existing = await WebviewWindow.getByLabel(windowLabel);
    if (existing) {
      await existing.setFocus();
      return;
    }

    const win = new WebviewWindow(windowLabel, {
      url,
      title: thread.subject ?? "Thread",
      width: 800,
      height: 700,
      center: true,
      dragDropEnabled: false,
    });

    win.once("tauri://error", (e) => {
      console.error("Failed to create pop-out window:", e);
    });
  } catch (err) {
    console.error("Failed to open pop-out window:", err);
  }
}

export function ThreadView({ thread }: ThreadViewProps) {
  const selectedAccountId = useAccountStore((s) => s.activeAccountId);
  // This view is one thread: it belongs to the thread's own account (unified inbox).
  const activeAccountId = thread.accountId ?? selectedAccountId;
  const contactSidebarVisible = useUIStore((s) => s.contactSidebarVisible);
  const toggleContactSidebar = useUIStore((s) => s.toggleContactSidebar);
  const taskSidebarVisible = useUIStore((s) => s.taskSidebarVisible);
  const [showTaskExtract, setShowTaskExtract] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [stageOptions, setStageOptions] = useState<SelectOption<string>[]>([]);
  useEffect(() => {
    const load = () =>
      getWorkflows()
        .then((flows) =>
          setStageOptions([
            { value: "none", label: "No workflow" },
            ...flows.flatMap((w) => w.stages.map((s) => ({ value: s.id, label: flows.length > 1 ? `${w.name}: ${s.name}` : s.name }))),
          ]),
        )
        .catch(() => {});
    void load();
    window.addEventListener(EXTRAS_CHANGED, load);
    return () => window.removeEventListener(EXTRAS_CHANGED, load);
  }, []);
  const updateThread = useThreadStore((s) => s.updateThread);
  const [messages, setMessages] = useState<DbMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const markedReadRef = useRef<string | null>(null);
  // null = not yet loaded; defer iframe rendering until setting is known
  const [blockImages, setBlockImages] = useState<boolean | null>(null);
  const [smartReplies, setSmartReplies] = useState(false);
  const [allowlistedSenders, setAllowlistedSenders] = useState<Set<string>>(new Set());

  // Preload settings eagerly on mount (parallel with message loading)
  useEffect(() => {
    getSetting("block_remote_images").then((val) => setBlockImages(val === "true"));
    getSetting("ai_smart_replies_enabled").then((val) => setSmartReplies(val === "true"));
  }, []);

  // Load messages
  useEffect(() => {
    if (!activeAccountId) return;
    setLoading(true);
    getMessagesForThread(activeAccountId, thread.id)
      .then(setMessages)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [activeAccountId, thread.id]);

  // Check per-sender allowlist (single batch query instead of N queries)
  useEffect(() => {
    if (!activeAccountId || messages.length === 0) return;
    let cancelled = false;

    const senders: string[] = [];
    for (const msg of messages) {
      if (msg.from_address) senders.push(msg.from_address);
    }
    const uniqueSenders = [...new Set(senders)];

    getAllowlistedSenders(activeAccountId, uniqueSenders).then((allowed) => {
      if (!cancelled) setAllowlistedSenders(allowed);
    });

    return () => { cancelled = true; };
  }, [activeAccountId, messages]);

  // Behaviour log: the thread was opened, and for how long it stayed open.
  useEffect(() => {
    const accountId = thread.accountId;
    const threadId = thread.id;
    const openedAt = Date.now();
    const viaSearch = useThreadStore.getState().searchThreadIds !== null;
    recordSignal("open", accountId, threadId, viaSearch ? { via: "search" } : undefined);
    return () => recordSignal("close", accountId, threadId, { ms: Date.now() - openedAt });
  }, [thread.accountId, thread.id]);

  // Auto-mark unread threads as read when opened (respects mark-as-read setting)
  const markAsReadBehavior = useUIStore((s) => s.markAsReadBehavior);
  useEffect(() => {
    if (!activeAccountId || thread.isRead || markedReadRef.current === thread.id) return;
    if (markAsReadBehavior === "manual") return;

    const markRead = () => {
      markedReadRef.current = thread.id;
      // Opening did this, not a choice to mark it read.
      runAsSync("auto", () => markThreadRead(activeAccountId, thread.id, [], true)).catch((err) => {
        console.error("Failed to mark thread as read:", err);
      });
    };

    if (markAsReadBehavior === "2s") {
      const timer = setTimeout(markRead, 2000);
      return () => clearTimeout(timer);
    }

    // instant
    markRead();
  }, [activeAccountId, thread.id, thread.isRead, updateThread, markAsReadBehavior]);

  const openComposer = useComposerStore((s) => s.openComposer);
  const openMenu = useContextMenuStore((s) => s.openMenu);
  const defaultReplyMode = useUIStore((s) => s.defaultReplyMode);
  const lastMessage = messages[messages.length - 1];

  const handleReply = useCallback(() => {
    if (!lastMessage) return;
    const { to } = replyRecipients(lastMessage, myAddresses(), false);
    openComposer({
      mode: "reply",
      to,
      subject: `Re: ${lastMessage.subject ?? ""}`,
      bodyHtml: buildQuote(lastMessage),
      threadId: lastMessage.thread_id,
      inReplyToMessageId: lastMessage.id,
    });
  }, [lastMessage, openComposer]);

  const handleReplyAll = useCallback(() => {
    if (!lastMessage) return;
    const { to, cc } = replyRecipients(lastMessage, myAddresses(), true);
    openComposer({
      mode: "replyAll",
      to,
      cc,
      subject: `Re: ${lastMessage.subject ?? ""}`,
      bodyHtml: buildQuote(lastMessage),
      threadId: lastMessage.thread_id,
      inReplyToMessageId: lastMessage.id,
    });
  }, [lastMessage, openComposer]);

  const handleForward = useCallback(() => {
    if (!lastMessage) return;
    openComposer({
      mode: "forward",
      to: [],
      subject: `Fwd: ${lastMessage.subject ?? ""}`,
      bodyHtml: buildForwardQuote(lastMessage),
      threadId: lastMessage.thread_id,
      inReplyToMessageId: lastMessage.id,
    });
  }, [lastMessage, openComposer]);

  const handlePrint = useCallback(() => {
    if (messages.length === 0) return;
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.left = "-9999px";
    iframe.style.top = "-9999px";
    iframe.style.width = "0";
    iframe.style.height = "0";
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
    if (!doc) { document.body.removeChild(iframe); return; }

    const messagesHtml = messages.map((msg) => {
      const date = new Date(msg.date).toLocaleString();
      const from = msg.from_name
        ? `${escapeHtml(msg.from_name)} &lt;${escapeHtml(msg.from_address ?? "")}&gt;`
        : escapeHtml(msg.from_address ?? "Unknown");
      const to = escapeHtml(msg.to_addresses ?? "");
      const body = msg.body_html ? sanitizeHtml(msg.body_html) : escapeHtml(msg.body_text ?? "");
      return `
        <div style="margin-bottom:24px;padding-bottom:16px;border-bottom:1px solid #e5e5e5">
          <div style="margin-bottom:8px;color:#666;font-size:12px">
            <strong>From:</strong> ${from}<br/>
            <strong>To:</strong> ${to}<br/>
            <strong>Date:</strong> ${date}
          </div>
          <div>${body}</div>
        </div>`;
    }).join("");

    const safeSubject = escapeHtml(thread.subject ?? "");
    doc.open();
    doc.write(`<!DOCTYPE html><html><head><title>${safeSubject || "Email"}</title>
      <style>body{font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:800px;margin:20px auto;color:#333;font-size:14px}
      h1{font-size:18px;margin-bottom:8px}img{max-width:100%}</style></head>
      <body><h1>${safeSubject || "(No subject)"}</h1>${messagesHtml}</body></html>`);
    doc.close();

    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => document.body.removeChild(iframe), 1000);
  }, [messages, thread.subject]);

  // Message-level keyboard navigation (ArrowUp / ArrowDown)
  const [focusedMsgIdx, setFocusedMsgIdx] = useState(-1);
  const messageRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Reset focused index when thread changes
  useEffect(() => {
    setFocusedMsgIdx(-1);
  }, [thread.id]);

  // Scroll focused message into view
  useEffect(() => {
    if (focusedMsgIdx >= 0 && messageRefs.current[focusedMsgIdx]) {
      messageRefs.current[focusedMsgIdx]!.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [focusedMsgIdx]);

  // Arrow keys step through messages only in full-screen thread view.
  // In split-pane mode, they move through the thread list instead (useKeyboardShortcuts).
  const readingPanePosition = useUIStore((s) => s.readingPanePosition);
  const messageCount = messages.length;
  const stepThroughMessages = readingPanePosition === "hidden";
  const nextMessage = useCallback(() => {
    setFocusedMsgIdx((prev) => (prev + 1 < messageCount ? prev + 1 : prev));
  }, [messageCount]);
  const prevMessage = useCallback(() => {
    setFocusedMsgIdx((prev) => (prev - 1 >= 0 ? prev - 1 : prev));
  }, []);
  useHotkey(appHotkeys["nav.msgNext"], nextMessage, { enabled: stepThroughMessages, ignoreInputs: true, conflictBehavior: "allow" });
  useHotkey(appHotkeys["nav.msgPrev"], prevMessage, { enabled: stepThroughMessages, ignoreInputs: true, conflictBehavior: "allow" });

  const [rawMessageTarget, setRawMessageTarget] = useState<{
    messageId: string;
    accountId: string;
  } | null>(null);

  // Listen for "View Source" event from context menu
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as {
        messageId: string;
        accountId: string;
      };
      setRawMessageTarget(detail);
    };
    window.addEventListener("velo-view-raw-message", handler);
    return () => window.removeEventListener("velo-view-raw-message", handler);
  }, []);

  // Listen for extract-task event from keyboard shortcut
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as { threadId: string } | undefined;
      if (detail?.threadId === thread.id) {
        setShowTaskExtract(true);
      }
    };
    window.addEventListener("velo-extract-task", handler);
    return () => window.removeEventListener("velo-extract-task", handler);
  }, [thread.id]);

  const handleMessageContextMenu = useCallback((e: React.MouseEvent, msg: DbMessage) => {
    e.preventDefault();
    openMenu("message", { x: e.clientX, y: e.clientY }, {
      messageId: msg.id,
      threadId: msg.thread_id,
      accountId: msg.account_id,
      fromAddress: msg.from_address,
      fromName: msg.from_name,
      replyTo: msg.reply_to,
      toAddresses: msg.to_addresses,
      ccAddresses: msg.cc_addresses,
      subject: msg.subject,
      date: msg.date,
      bodyHtml: msg.body_html,
      bodyText: msg.body_text,
    });
  }, [openMenu]);

  const handleExport = useCallback(async () => {
    if (messages.length === 0) return;
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const { writeTextFile } = await import("@tauri-apps/plugin-fs");

      const emlParts = messages.map((msg) => {
        const date = new Date(msg.date).toUTCString();
        const from = msg.from_name
          ? `${msg.from_name} <${msg.from_address}>`
          : (msg.from_address ?? "");
        const lines = [
          `From: ${from}`,
          `To: ${msg.to_addresses ?? ""}`,
          msg.cc_addresses ? `Cc: ${msg.cc_addresses}` : null,
          `Subject: ${msg.subject ?? ""}`,
          `Date: ${date}`,
          `Message-ID: <${msg.id}>`,
          `MIME-Version: 1.0`,
          `Content-Type: text/html; charset=UTF-8`,
          ``,
          msg.body_html ?? msg.body_text ?? "",
        ].filter((l): l is string => l !== null);
        return lines.join("\r\n");
      });

      const content = emlParts.join("\r\n\r\n");
      const defaultName = `${(thread.subject ?? "email").replace(/[^a-zA-Z0-9_-]/g, "_")}.eml`;

      const filePath = await save({
        defaultPath: defaultName,
        filters: [{ name: "Email", extensions: ["eml"] }],
      });
      if (filePath) {
        await writeTextFile(filePath, content);
      }
    } catch (err) {
      console.error("Failed to export thread:", err);
    }
  }, [messages, thread.subject]);

  if (loading) {
    // The subject shows at once; the placeholder only if loading is slow, so a quick open doesn't flash.
    return (
      <div className="flex flex-col h-full">
        <div className="h-12 shrink-0 border-b border-border-secondary" />
        <div className="mx-auto w-full max-w-[880px] px-8 pt-6 pb-2">
          <h1 className="truncate text-[20px] leading-[1.25] font-semibold tracking-[-0.015em] text-text-primary">
            {threadTitle(thread)}
          </h1>
        </div>
        <div className="mx-auto w-full max-w-[880px] px-2 opacity-0 [animation:fadeIn_200ms_ease-out_400ms_forwards]">
          <MessageSkeleton />
        </div>
      </div>
    );
  }

  // Detect no-reply senders — disable reply buttons but still allow forward
  const noReply = isNoReplyAddress(lastMessage?.reply_to ?? lastMessage?.from_address);

  // Get the primary sender for the contact sidebar
  const primarySender = lastMessage?.from_address ?? null;
  const primarySenderName = lastMessage?.from_name ?? null;

  return (
    <div className="flex h-full @container relative">
      <div className="flex flex-col flex-1 min-w-0">
        {/* Unified action bar */}
        <ActionBar
          thread={thread}
          messages={messages}
          noReply={noReply}
          defaultReplyMode={defaultReplyMode}
          contactSidebarVisible={contactSidebarVisible}
          taskSidebarVisible={taskSidebarVisible}
          onReply={handleReply}
          onReplyAll={handleReplyAll}
          onForward={handleForward}
          onPrint={handlePrint}
          onExport={handleExport}
          onPopOut={() => handlePopOut(thread)}
          onToggleContactSidebar={toggleContactSidebar}
          onToggleTaskSidebar={() => useUIStore.getState().toggleTaskSidebar()}
        />

        {/* Thread subject */}
        <div className="group/title mx-auto w-full max-w-[880px] px-8 pt-6 pb-2">
          <h1 className="text-[20px] leading-[1.25] font-semibold tracking-[-0.015em] text-text-primary flex items-center gap-2">
            <span className="min-w-0 truncate" title={thread.subjectOverride ? `Original: ${thread.subject ?? "(No subject)"}` : undefined}>
              {threadTitle(thread)}
            </span>
            <span className="ml-auto flex items-center gap-0.5 shrink-0 font-normal tracking-normal opacity-0 transition-opacity duration-150 ease-out group-hover/title:opacity-100 focus-within:opacity-100">
              <IconButton
                label="Rename subject (only you see it)"
                icon={<PencilLine className="size-4" />}
                onClick={() =>
                  promptText({
                    title: "Rename subject",
                    label: "Shown only to you. Leave empty to restore the original.",
                    defaultValue: thread.subjectOverride ?? thread.subject ?? "",
                    allowEmpty: true,
                    onSubmit: (value) => void renameThread(thread, value),
                  })
                }
              />
              <IconButton
                label={thread.stickyNote ? "Edit sticky note" : "Add sticky note"}
                icon={<StickyNote className={`size-4 ${thread.stickyNote ? "text-warning" : ""}`} />}
                onClick={() =>
                  promptText({
                    title: "Sticky note",
                    label: "Shown on this conversation's row. Leave empty to remove.",
                    defaultValue: thread.stickyNote ?? "",
                    allowEmpty: true,
                    onSubmit: (value) => void setStickyNote(thread, value),
                  })
                }
              />
              <IconButton
                label={notesOpen ? "Hide note box" : "Add a note to self"}
                icon={<NotebookPen className="size-4" />}
                onClick={() => setNotesOpen((v) => !v)}
              />
              <IconButton
                label={thread.pile === "reply_later" ? "Remove from Reply Later" : "Reply later"}
                icon={<CornerUpLeft className={`size-4 ${thread.pile === "reply_later" ? "text-accent" : ""}`} />}
                onClick={() => void setPile(thread, thread.pile === "reply_later" ? null : "reply_later")}
              />
              <IconButton
                label={thread.pile === "set_aside" ? "Remove from Set Aside" : "Set aside"}
                icon={<SquareStack className={`size-4 ${thread.pile === "set_aside" ? "text-accent" : ""}`} />}
                onClick={() => void setPile(thread, thread.pile === "set_aside" ? null : "set_aside")}
              />
              <IconButton
                label={thread.notify ? "Stop notifying me of replies" : "Notify me of replies"}
                icon={<BellPlus className={`size-4 ${thread.notify ? "text-accent" : ""}`} />}
                onClick={() => void setThreadNotify(thread, !thread.notify)}
              />
              {!!thread.mergedCount && (
                <IconButton
                  label={`Unmerge ${thread.mergedCount} merged conversation${thread.mergedCount === 1 ? "" : "s"}`}
                  icon={<Split className="size-4 text-accent" />}
                  onClick={() => void unmergeThread(thread)}
                />
              )}
            </span>
            {stageOptions.length > 1 && (
              <span className="shrink-0 font-normal tracking-normal">
                <Select
                  aria-label="Workflow stage"
                  options={stageOptions}
                  value={thread.stageId ?? "none"}
                  onValueChange={(value: string) => void setStage(thread, value === "none" ? null : value)}
                />
              </span>
            )}
            {thread.isMuted && (
              <Tooltip content="Muted" type="label">
                <span role="img" aria-label="Muted" className="text-text-tertiary shrink-0">
                  <VolumeX size={16} aria-hidden="true" />
                </span>
              </Tooltip>
            )}
          </h1>
          <div className="text-[12px] text-text-tertiary tabular-nums mt-1">
            {messages.length} message{messages.length !== 1 ? "s" : ""} in this thread
          </div>
        </div>

        {activeAccountId && (
          <ThreadNotes accountId={thread.accountId} threadId={thread.id} open={notesOpen} />
        )}

        <TriageBar accountId={thread.accountId} threadId={thread.id} />

        {/* AI Summary */}
        {activeAccountId && (
          <div className="mx-auto w-full max-w-[880px]">
            <ThreadSummary
              threadId={thread.id}
              accountId={activeAccountId}
              messages={messages}
            />
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[880px] px-4 pt-2">
          <ErrorBoundary name="MessageList">
            {messages.map((msg, i) => (
              <MessageItem
                key={msg.id}
                ref={(el) => { messageRefs.current[i] = el; }}
                message={msg}
                isLast={i === messages.length - 1}
                focused={i === focusedMsgIdx}
                blockImages={blockImages}
                senderAllowlisted={msg.from_address ? allowlistedSenders.has(msg.from_address) : false}
                isSpam={thread.labelIds.includes("SPAM")}
                onContextMenu={(e) => handleMessageContextMenu(e, msg)}
              />
            ))}
          </ErrorBoundary>
          </div>

          {/* Smart Reply Suggestions */}
          {smartReplies && activeAccountId && messages.length > 0 && (
            <SmartReplySuggestions
              threadId={thread.id}
              accountId={activeAccountId}
              messages={messages}
              noReply={noReply}
            />
          )}

          {/* Inline Reply */}
          {activeAccountId && (
            <InlineReply
              thread={thread}
              messages={messages}
              accountId={activeAccountId}
              noReply={noReply}
              onSent={() => {
                // Reload messages after sending
                getMessagesForThread(activeAccountId, thread.id)
                  .then(setMessages)
                  .catch(console.error);
              }}
            />
          )}
        </div>
      </div>

      {/* Contact sidebar — overlay at narrow widths, inline at wide */}
      {contactSidebarVisible && primarySender && activeAccountId && (
        <>
          {/* Backdrop for overlay mode (narrow widths) */}
          <div
            className="absolute inset-0 z-10 bg-black/20 @[640px]:hidden"
            onClick={toggleContactSidebar}
          />
          <div className="absolute right-0 top-0 bottom-0 z-20 shadow-[var(--glass-shadow-elevated)] @[640px]:relative @[640px]:z-auto @[640px]:shadow-none">
            <ContactSidebar
              email={primarySender}
              name={primarySenderName}
              accountId={activeAccountId}
              onClose={toggleContactSidebar}
            />
          </div>
        </>
      )}

      {/* Task sidebar */}
      {taskSidebarVisible && activeAccountId && (
        <TaskSidebar accountId={activeAccountId} threadId={thread.id} />
      )}

      {/* Raw message source modal */}
      {rawMessageTarget && (
        <RawMessageModal
          isOpen={true}
          onClose={() => setRawMessageTarget(null)}
          messageId={rawMessageTarget.messageId}
          accountId={rawMessageTarget.accountId}
        />
      )}

      {/* AI Task Extraction Dialog */}
      {showTaskExtract && activeAccountId && (
        <AiTaskExtractDialog
          threadId={thread.id}
          accountId={activeAccountId}
          messages={messages}
          onClose={() => setShowTaskExtract(false)}
        />
      )}
    </div>
  );
}

function buildQuote(msg: DbMessage): string {
  const date = new Date(msg.date).toLocaleString();
  const from = msg.from_name
    ? `${escapeHtml(msg.from_name)} &lt;${escapeHtml(msg.from_address ?? "")}&gt;`
    : escapeHtml(msg.from_address ?? "Unknown");
  const body = msg.body_html ? sanitizeHtml(msg.body_html) : escapeHtml(msg.body_text ?? "");
  return `<br><br><div style="border-left:2px solid #ccc;padding-left:12px;margin-left:0;color:#666">On ${date}, ${from} wrote:<br>${body}</div>`;
}

function buildForwardQuote(msg: DbMessage): string {
  const date = new Date(msg.date).toLocaleString();
  const body = msg.body_html ? sanitizeHtml(msg.body_html) : escapeHtml(msg.body_text ?? "");
  return `<br><br>---------- Forwarded message ---------<br>From: ${escapeHtml(msg.from_name ?? "")} &lt;${escapeHtml(msg.from_address ?? "")}&gt;<br>Date: ${date}<br>Subject: ${escapeHtml(msg.subject ?? "")}<br>To: ${escapeHtml(msg.to_addresses ?? "")}<br><br>${body}`;
}
