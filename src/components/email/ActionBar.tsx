import { useState, useEffect } from "react";
import type { Thread } from "@/stores/threadStore";
import { useThreadStore } from "@/stores/threadStore";
import { useAccountStore } from "@/stores/accountStore";
import { useActiveLabel } from "@/hooks/useRouteNavigation";
import { archiveThread, trashThread, permanentDeleteThread, markThreadRead, starThread, spamThread } from "@/services/emailActions";
import { deleteThread as deleteThreadFromDb, pinThread as pinThreadDb, unpinThread as unpinThreadDb, muteThread as muteThreadDb, unmuteThread as unmuteThreadDb } from "@/services/db/threads";
import { deleteDraftsForThread } from "@/services/gmail/draftDeletion";
import { snoozeThread } from "@/services/snooze/snoozeManager";
import { getGmailClient } from "@/services/gmail/tokenManager";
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

export function ActionBar({ thread, messages, noReply, defaultReplyMode = "reply", contactSidebarVisible, taskSidebarVisible, onReply, onReplyAll, onForward, onPrint, onExport, onPopOut, onToggleContactSidebar, onToggleTaskSidebar }: ActionBarProps) {
  const updateThread = useThreadStore((s) => s.updateThread);
  const removeThread = useThreadStore((s) => s.removeThread);
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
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
    const isTrashView = activeLabel === "trash";
    const isDraftsView = activeLabel === "drafts";
    if (isTrashView) {
      await permanentDeleteThread(activeAccountId, thread.id, []);
      await deleteThreadFromDb(activeAccountId, thread.id);
    } else if (isDraftsView) {
      removeThread(thread.id);
      try {
        const client = await getGmailClient(activeAccountId);
        await deleteDraftsForThread(client, activeAccountId, thread.id);
      } catch (err) {
        console.error("Failed to delete drafts:", err);
      }
    } else {
      await trashThread(activeAccountId, thread.id, []);
    }
  };

  const handleSnooze = async (until: number) => {
    if (!activeAccountId) return;
    setShowSnooze(false);
    try {
      await snoozeThread(activeAccountId, thread.id, until);
      removeThread(thread.id);
    } catch (err) {
      console.error("Failed to snooze:", err);
    }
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

  const handleTogglePin = async () => {
    if (!activeAccountId) return;
    const newPinned = !thread.isPinned;
    updateThread(thread.id, { isPinned: newPinned });
    try {
      if (newPinned) {
        await pinThreadDb(activeAccountId, thread.id);
      } else {
        await unpinThreadDb(activeAccountId, thread.id);
      }
    } catch (err) {
      console.error("Failed to toggle pin:", err);
      updateThread(thread.id, { isPinned: !newPinned });
    }
  };

  const handleToggleMute = async () => {
    if (!activeAccountId) return;
    const newMuted = !thread.isMuted;
    if (newMuted) {
      // Mute: mark as muted and archive
      updateThread(thread.id, { isMuted: true });
      try {
        await muteThreadDb(activeAccountId, thread.id);
        await archiveThread(activeAccountId, thread.id, []);
      } catch (err) {
        console.error("Failed to mute:", err);
        await unmuteThreadDb(activeAccountId, thread.id);
        updateThread(thread.id, { isMuted: false });
      }
    } else {
      // Unmute
      updateThread(thread.id, { isMuted: false });
      try {
        await unmuteThreadDb(activeAccountId, thread.id);
      } catch (err) {
        console.error("Failed to unmute:", err);
        updateThread(thread.id, { isMuted: true });
      }
    }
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
        className="flex w-full max-w-none flex-nowrap items-center gap-1 rounded-none border-x-0 border-t-0 border-b border-border-secondary bg-bg-secondary px-3 py-3"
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
                  icon={replyPrimary ? <ReplyAll size={15} /> : <Reply size={15} />}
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
                  icon={replyPrimary ? <Reply size={15} /> : <ReplyAll size={15} />}
                  onClick={replyPrimary ? onReply : onReplyAll}
                />
              }
            />
            <ToolbarButton render={<IconButton variant="secondary" label="Forward" shortcut={shortcutLabel("action.forward")} icon={<Forward size={15} />} onClick={onForward} />} />
            <ToolbarSeparator className="mx-1 my-0 h-5 self-center bg-border-secondary" />
          </>
        )}

        <ToolbarButton render={<IconButton variant="secondary" label="Archive" shortcut={shortcutLabel("action.archive")} icon={<Archive size={15} />} onClick={handleArchive} />} />
        <ToolbarButton render={<IconButton variant="secondary" label="Delete" shortcut={shortcutLabel("action.delete")} icon={<Trash2 size={15} />} onClick={handleDelete} />} />
        <ToolbarButton
          render={
            <IconButton
              variant="secondary"
              label={thread.isRead ? "Mark unread" : "Mark read"}
              icon={thread.isRead ? <Mail size={15} /> : <MailOpen size={15} />}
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
              icon={<Star size={15} className={thread.isStarred ? "fill-current" : ""} />}
              onClick={handleToggleStar}
              className={thread.isStarred ? "text-warning!" : ""}
            />
          }
        />
        <ToolbarButton render={<IconButton variant="secondary" label="Snooze" shortcut="h" icon={<Clock size={15} />} onClick={() => setShowSnooze(true)} />} />
        <ToolbarButton
          render={
            <IconButton
              variant="secondary"
              label={isSpamView ? "Not Spam" : "Report Spam"}
              shortcut={shortcutLabel("action.spam")}
              icon={<Ban size={15} />}
              onClick={handleSpam}
            />
          }
        />
        <ToolbarButton
          render={
            <IconButton
              variant="secondary"
              label="Move to folder"
              shortcut={shortcutLabel("action.moveToFolder")}
              icon={<FolderInput size={15} />}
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
              icon={<Pin size={15} className={thread.isPinned ? "fill-current" : ""} />}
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
              icon={<VolumeX size={15} className={thread.isMuted ? "fill-current" : ""} />}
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
                icon={<BellRing size={15} className="fill-current" />}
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
                icon={<BellRing size={15} />}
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
                icon={<MailMinus size={15} />}
                onClick={handleUnsubscribe}
                className={unsubscribeStatus === "done" ? "text-success!" : ""}
              />
            }
          />
        )}

        <div className="ml-auto" />

        <ToolbarButton render={<IconButton variant="secondary" label="Print" icon={<Printer size={15} />} onClick={onPrint} />} />
        <ToolbarButton render={<IconButton variant="secondary" label="Export as .eml" icon={<Download size={15} />} onClick={onExport} />} />
        <ToolbarButton render={<IconButton variant="secondary" label="Open in new window" icon={<ExternalLink size={15} />} onClick={onPopOut} />} />
        <ToolbarButton
          render={
            <IconButton
              variant="secondary"
              label={taskSidebarVisible ? "Hide task panel" : "Show task panel"}
              icon={<ListTodo size={15} className={taskSidebarVisible ? "text-accent" : ""} />}
              onClick={onToggleTaskSidebar}
            />
          }
        />
        <ToolbarButton
          render={
            <IconButton
              variant="secondary"
              label={contactSidebarVisible ? "Hide contact sidebar" : "Show contact sidebar"}
              icon={contactSidebarVisible ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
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
