import { useState, useEffect } from "react";
import type { Thread } from "@/stores/threadStore";
import { useAccountStore } from "@/stores/accountStore";
import { useActiveLabel } from "@/hooks/useRouteNavigation";
import { archiveThread, markThreadRead, starThread, spamThread } from "@/services/emailActions";
import { deleteThreads } from "@/services/threads/deleteThreads";
import { setThreadMuted, setThreadsPinned, snoozeThreads } from "@/services/threads/threadActions";
import { SnoozeDialog } from "./SnoozeDialog";
import { FollowUpDialog } from "./FollowUpDialog";
import { Archive, Trash2, MailOpen, Mail, Star, Clock, Ban, Pin, MailMinus, BellRing, VolumeX, Reply, ReplyAll, Forward, FolderInput, Printer, Download, ExternalLink, PanelRightClose, PanelRightOpen, ListTodo } from "lucide-react";
import type { DbMessage } from "@/services/db/messages";
import { insertFollowUpReminder, getFollowUpForThread, cancelFollowUpForThread } from "@/services/db/followUpReminders";
import { Toolbar, ToolbarButton, ToolbarSeparator } from "@ui-sdk/react/toolbar";
import { IconButton } from "@/components/ui/IconButton";
import { useShortcutLabel } from "@/hooks/useShortcutLabel";

interface ActionBarProps {
  thread: Thread;
  messages?: DbMessage[];
  noReply?: boolean;
  defaultReplyMode?: "reply" | "replyAll";
  contactSidebarVisible?: boolean;
  taskSidebarVisible?: boolean;
  onReply?: () => void;
  onReplyAll?: () => void;
  onForward?: () => void;
  onPrint?: () => void;
  onExport?: () => void;
  onPopOut?: () => void;
  onToggleContactSidebar?: () => void;
  onToggleTaskSidebar?: () => void;
}

// Groups are separated by space, not lines.
const GROUP_GAP = "mx-1.5 my-0 h-4 w-0 self-center border-0 bg-transparent";

export function ActionBar({ thread, messages, noReply, defaultReplyMode = "reply", contactSidebarVisible, taskSidebarVisible, onReply, onReplyAll, onForward, onPrint, onExport, onPopOut, onToggleContactSidebar, onToggleTaskSidebar }: ActionBarProps) {
  const selectedAccountId = useAccountStore((s) => s.activeAccountId);
  // Every action here is on this thread, so it belongs to the thread's own account (unified inbox).
  const activeAccountId = thread.accountId ?? selectedAccountId;
  const activeLabel = useActiveLabel();
  const [showSnooze, setShowSnooze] = useState(false);
  const [showFollowUp, setShowFollowUp] = useState(false);
  const [hasFollowUp, setHasFollowUp] = useState(false);
  const isSpamView = activeLabel === "spam";
  const shortcutLabel = useShortcutLabel();
  const hasLastMessage = !!messages?.length;

  // Check if thread has an active follow-up reminder
  useEffect(() => {
    if (!activeAccountId) return;
    getFollowUpForThread(activeAccountId, thread.id)
      .then((r) => setHasFollowUp(r !== null))
      .catch(() => setHasFollowUp(false));
  }, [activeAccountId, thread.id]);

  const handleToggleRead = async () => {
    if (!activeAccountId) return;
    await markThreadRead(activeAccountId, thread.id, [], !thread.isRead);
  };

  const handleToggleStar = async () => {
    if (!activeAccountId) return;
    await starThread(activeAccountId, thread.id, [], !thread.isStarred);
  };

  const handleArchive = async () => {
    if (!activeAccountId) return;
    await archiveThread(activeAccountId, thread.id, []);
  };

  const handleDelete = async () => {
    if (!activeAccountId) return;
    await deleteThreads([{ id: thread.id, accountId: activeAccountId }], activeLabel);
  };

  const handleSnooze = async (until: number) => {
    if (!activeAccountId) return;
    setShowSnooze(false);
    await snoozeThreads([{ id: thread.id, accountId: activeAccountId }], until);
  };

  const handleSpam = async () => {
    if (!activeAccountId) return;
    await spamThread(activeAccountId, thread.id, [], !isSpamView);
  };

  // Find the first message with an unsubscribe header
  const unsubscribeMessage = messages?.find((m) => m.list_unsubscribe);
  const hasUnsubscribe = !!unsubscribeMessage?.list_unsubscribe;
  const [unsubscribeStatus, setUnsubscribeStatus] = useState<"idle" | "loading" | "done">("idle");

  const handleUnsubscribe = async () => {
    if (!unsubscribeMessage?.list_unsubscribe || !activeAccountId) return;
    setUnsubscribeStatus("loading");
    try {
      const { executeUnsubscribe } = await import("@/services/unsubscribe/unsubscribeManager");
      const result = await executeUnsubscribe(
        activeAccountId,
        thread.id,
        unsubscribeMessage.from_address ?? "unknown",
        unsubscribeMessage.from_name,
        unsubscribeMessage.list_unsubscribe,
        unsubscribeMessage.list_unsubscribe_post,
      );
      if (result.success) {
        setUnsubscribeStatus("done");
        // Auto-archive after successful unsubscribe
        await archiveThread(activeAccountId, thread.id, []);
      } else {
        setUnsubscribeStatus("idle");
      }
    } catch (err) {
      console.error("Failed to unsubscribe:", err);
      setUnsubscribeStatus("idle");
    }
  };

  // Optimistic: the row changes at once and comes back if the save fails.
  const handleTogglePin = async () => {
    if (!activeAccountId) return;
    await setThreadsPinned([{ id: thread.id, accountId: activeAccountId }], !thread.isPinned);
  };

  // Muting also archives, so later replies stay out of the inbox.
  const handleToggleMute = async () => {
    if (!activeAccountId) return;
    await setThreadMuted({ id: thread.id, accountId: activeAccountId }, !thread.isMuted);
  };

  const handleFollowUp = async (remindAt: number) => {
    if (!activeAccountId || !messages || messages.length === 0) return;
    setShowFollowUp(false);
    const lastMsg = messages[messages.length - 1]!;
    try {
      await insertFollowUpReminder(activeAccountId, thread.id, lastMsg.id, remindAt);
      setHasFollowUp(true);
    } catch (err) {
      console.error("Failed to set follow-up reminder:", err);
    }
  };

  const handleCancelFollowUp = async () => {
    if (!activeAccountId) return;
    try {
      await cancelFollowUpForThread(activeAccountId, thread.id);
      setHasFollowUp(false);
    } catch (err) {
      console.error("Failed to cancel follow-up:", err);
    }
  };

  const replyPrimary = defaultReplyMode === "replyAll";
  const noReplyLabel = "This sender does not accept replies";

  return (
    <>
      <Toolbar
        aria-label="Thread actions"
        className="flex h-12 w-full max-w-none flex-nowrap items-center gap-0.5 rounded-none border-x-0 border-t-0 border-b border-border-secondary bg-transparent px-3 py-0"
      >
        {hasLastMessage && (
          <>
            <ToolbarButton
              disabled={noReply}
              render={
                <IconButton
                  variant="secondary"
                  label={noReply ? noReplyLabel : replyPrimary ? "Reply All" : "Reply"}
                  shortcut={noReply ? undefined : shortcutLabel("action.reply")}
                  icon={replyPrimary ? <ReplyAll size={16} /> : <Reply size={16} />}
                  onClick={replyPrimary ? onReplyAll : onReply}
                />
              }
            />
            <ToolbarButton
              disabled={noReply}
              render={
                <IconButton
                  variant="secondary"
                  label={noReply ? noReplyLabel : replyPrimary ? "Reply" : "Reply All"}
                  shortcut={noReply ? undefined : shortcutLabel("action.replyAll")}
                  icon={replyPrimary ? <Reply size={16} /> : <ReplyAll size={16} />}
                  onClick={replyPrimary ? onReply : onReplyAll}
                />
              }
            />
            <ToolbarButton render={<IconButton variant="secondary" label="Forward" shortcut={shortcutLabel("action.forward")} icon={<Forward size={16} />} onClick={onForward} />} />
            <ToolbarSeparator className={GROUP_GAP} />
          </>
        )}

        <ToolbarButton render={<IconButton variant="secondary" label="Archive" shortcut={shortcutLabel("action.archive")} icon={<Archive size={16} />} onClick={handleArchive} />} />
        <ToolbarButton render={<IconButton variant="secondary" label="Delete" shortcut={shortcutLabel("action.delete")} icon={<Trash2 size={16} />} onClick={handleDelete} className="hover:text-danger!" />} />
        <ToolbarSeparator className={GROUP_GAP} />
        <ToolbarButton
          render={
            <IconButton
              variant="secondary"
              label={thread.isRead ? "Mark unread" : "Mark read"}
              icon={thread.isRead ? <Mail size={16} /> : <MailOpen size={16} />}
              onClick={handleToggleRead}
            />
          }
        />
        <ToolbarButton
          render={
            <IconButton
              variant="secondary"
              label={thread.isStarred ? "Unstar" : "Star"}
              shortcut={shortcutLabel("action.star")}
              icon={<Star size={16} className={thread.isStarred ? "fill-current" : ""} />}
              onClick={handleToggleStar}
              className={thread.isStarred ? "text-warning!" : ""}
            />
          }
        />
        <ToolbarButton render={<IconButton variant="secondary" label="Snooze" shortcut="h" icon={<Clock size={16} />} onClick={() => setShowSnooze(true)} />} />
        <ToolbarButton
          render={
            <IconButton
              variant="secondary"
              label={isSpamView ? "Not Spam" : "Report Spam"}
              shortcut={shortcutLabel("action.spam")}
              icon={<Ban size={16} />}
              onClick={handleSpam}
              className="hover:text-danger!"
            />
          }
        />
        <ToolbarButton
          render={
            <IconButton
              variant="secondary"
              label="Move to folder"
              shortcut={shortcutLabel("action.moveToFolder")}
              icon={<FolderInput size={16} />}
              onClick={() => {
                if (!activeAccountId) return;
                window.dispatchEvent(new CustomEvent("velo-move-to-folder", { detail: { threadIds: [thread.id] } }));
              }}
            />
          }
        />
        <ToolbarButton
          render={
            <IconButton
              variant="secondary"
              label={thread.isPinned ? "Unpin" : "Pin"}
              shortcut={shortcutLabel("action.pin")}
              icon={<Pin size={16} className={thread.isPinned ? "fill-current" : ""} />}
              onClick={handleTogglePin}
              className={thread.isPinned ? "text-accent!" : ""}
            />
          }
        />
        <ToolbarButton
          render={
            <IconButton
              variant="secondary"
              label={thread.isMuted ? "Unmute" : "Mute"}
              shortcut={shortcutLabel("action.mute")}
              icon={<VolumeX size={16} className={thread.isMuted ? "fill-current" : ""} />}
              onClick={handleToggleMute}
              className={thread.isMuted ? "text-warning!" : ""}
            />
          }
        />
        {hasFollowUp ? (
          <ToolbarButton
            render={
              <IconButton
                variant="secondary"
                label="Cancel follow-up reminder"
                icon={<BellRing size={16} className="fill-current" />}
                onClick={handleCancelFollowUp}
                className="text-accent!"
              />
            }
          />
        ) : (
          <ToolbarButton
            render={
              <IconButton
                variant="secondary"
                label="Remind me if no reply"
                icon={<BellRing size={16} />}
                onClick={() => setShowFollowUp(true)}
              />
            }
          />
        )}
        {hasUnsubscribe && (
          <ToolbarButton
            render={
              <IconButton
                variant="secondary"
                label={unsubscribeStatus === "loading" ? "Unsubscribing..." : unsubscribeStatus === "done" ? "Unsubscribed" : "Unsubscribe"}
                shortcut={unsubscribeStatus === "idle" ? shortcutLabel("action.unsubscribe") : undefined}
                icon={<MailMinus size={16} />}
                onClick={handleUnsubscribe}
                className={unsubscribeStatus === "done" ? "text-success!" : ""}
              />
            }
          />
        )}

        <div className="ml-auto" />

        <ToolbarButton render={<IconButton variant="secondary" label="Print" icon={<Printer size={16} />} onClick={onPrint} />} />
        <ToolbarButton render={<IconButton variant="secondary" label="Export as .eml" icon={<Download size={16} />} onClick={onExport} />} />
        <ToolbarButton render={<IconButton variant="secondary" label="Open in new window" icon={<ExternalLink size={16} />} onClick={onPopOut} />} />
        <ToolbarButton
          render={
            <IconButton
              variant="secondary"
              label={taskSidebarVisible ? "Hide task panel" : "Show task panel"}
              icon={<ListTodo size={16} className={taskSidebarVisible ? "text-accent" : ""} />}
              onClick={onToggleTaskSidebar}
            />
          }
        />
        <ToolbarButton
          render={
            <IconButton
              variant="secondary"
              label={contactSidebarVisible ? "Hide contact sidebar" : "Show contact sidebar"}
              icon={contactSidebarVisible ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
              onClick={onToggleContactSidebar}
            />
          }
        />
      </Toolbar>

      <SnoozeDialog
        isOpen={showSnooze}
        onSnooze={handleSnooze}
        onClose={() => setShowSnooze(false)}
      />
      <FollowUpDialog
        isOpen={showFollowUp}
        onSetReminder={handleFollowUp}
        onClose={() => setShowFollowUp(false)}
      />
    </>
  );
}
