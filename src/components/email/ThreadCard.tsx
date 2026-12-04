import { useAvatar } from "@/hooks/useAvatar";
import { memo, useMemo, useState } from "react";
import { ThreadQuickActions } from "./ThreadQuickActions";
import { AttachmentStrip } from "./AttachmentStrip";
import type { ThreadPreviews } from "@/services/attachments/previews";
import { useDraggable } from "@dnd-kit/core";
import type { Thread } from "@/stores/threadStore";
import { useThreadStore } from "@/stores/threadStore";
import { threadTitle } from "@/utils/threadTitle";
import { useUIStore } from "@/stores/uiStore";
import { useActiveLabel } from "@/hooks/useRouteNavigation";
import { formatRelativeDate } from "@/utils/date";
import { Paperclip, Star, Check, Pin, BellRing, VolumeX, Square, CornerUpLeft, SquareStack, BellPlus, GitMerge } from "lucide-react";
import type { DragData } from "@/components/dnd/DndProvider";

const CATEGORY_COLORS: Record<string, string> = {
  Updates: "bg-yellow-500/15 text-yellow-600 dark:text-yellow-400",
  Promotions: "bg-green-500/15 text-green-600 dark:text-green-400",
  Social: "bg-purple-500/15 text-purple-600 dark:text-purple-400",
  Newsletters: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
};

interface ThreadCardProps {
  thread: Thread;
  isSelected: boolean;
  onClick: (thread: Thread) => void;
  onContextMenu?: (e: React.MouseEvent, threadId: string) => void;
  category?: string;
  showCategoryBadge?: boolean;
  hasFollowUp?: boolean;
  /** Receiving account, shown in the all-accounts view. */
  accountLabel?: string;
  /** Attachment previews shown under the row. */
  previews?: ThreadPreviews;
}

export const ThreadCard = memo(function ThreadCard({ thread, isSelected, onClick, onContextMenu, category, showCategoryBadge, hasFollowUp, accountLabel, previews }: ThreadCardProps) {
  const isMultiSelected = useThreadStore((s) => s.selectedThreadIds.has(thread.id));
  const hasMultiSelect = useThreadStore((s) => s.selectedThreadIds.size > 0);
  const toggleThreadSelection = useThreadStore((s) => s.toggleThreadSelection);
  const selectThreadRange = useThreadStore((s) => s.selectThreadRange);
  const activeLabel = useActiveLabel();
  const emailDensity = useUIStore((s) => s.emailDensity);
  const isSpam = thread.labelIds.includes("SPAM");

  // Read selectedThreadIds lazily for drag — avoids subscribing all cards to the Set reference
  const dragData: DragData = useMemo(() => ({
    threadIds: hasMultiSelect && isMultiSelected
      ? [...useThreadStore.getState().selectedThreadIds]
      : [thread.id],
    sourceLabel: activeLabel,
  }), [hasMultiSelect, isMultiSelected, thread.id, activeLabel]);

  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `thread-${thread.id}`,
    data: dragData,
  });

  const handleClick = (e: React.MouseEvent) => {
    // The avatar doubles as the row's checkbox.
    if (!e.shiftKey && (e.target as HTMLElement).closest("[data-row-select]")) {
      e.preventDefault();
      toggleThreadSelection(thread.id);
      return;
    }
    if (e.shiftKey) {
      e.preventDefault();
      selectThreadRange(thread.id);
    } else if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      toggleThreadSelection(thread.id);
    } else if (hasMultiSelect) {
      toggleThreadSelection(thread.id);
    } else {
      onClick(thread);
    }
  };

  const handleContextMenu = onContextMenu
    ? (e: React.MouseEvent) => onContextMenu(e, thread.id)
    : undefined;
  const avatarUrl = useAvatar(thread.fromAddress);
  const [actionsShown, setActionsShown] = useState(false);
  const initial = (
    thread.fromName?.[0] ??
    thread.fromAddress?.[0] ??
    "?"
  ).toUpperCase();

  const sender = thread.fromName ?? thread.fromAddress ?? "Unknown";
  const date = formatRelativeDate(thread.lastMessageAt);

  return (
    <div
      className="relative"
      onMouseEnter={() => setActionsShown(true)}
      onMouseLeave={() => setActionsShown(false)}
      onFocus={() => setActionsShown(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setActionsShown(false);
      }}
    >
    <button
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={handleClick}
      onContextMenu={handleContextMenu}
      aria-label={`${thread.isRead ? "" : "Unread "}email from ${sender}: ${threadTitle(thread)}`}
      aria-selected={isSelected}
      className={`w-full text-left group ${
        emailDensity === "compact" ? "px-3 py-1.5" : emailDensity === "spacious" ? "px-4 py-3" : "px-4 py-2"
      } ${
        isDragging
          ? "opacity-50"
          : isMultiSelected
            ? "bg-accent/15"
            : isSelected
              ? "bg-bg-selected"
              : actionsShown
                ? "bg-bg-hover"
                : "hover:bg-bg-hover"
      } ${isSpam ? "bg-red-500/8 dark:bg-red-500/10" : ""}`}
    >
      {/* One line when the list is wide, two when it shares the window with the reading pane. */}
      <div className="flex items-center gap-3">
        <div
          data-row-select
          title="Select"
          className={`rounded-full flex items-center justify-center shrink-0 font-medium text-white overflow-hidden ${
            emailDensity === "compact" ? "w-6 h-6 text-[0.625rem]" : "w-8 h-8 text-xs"
          } ${isMultiSelected ? "bg-accent" : "bg-bg-tertiary text-text-secondary"}`}
        >
          {isMultiSelected ? (
            <Check size={14} />
          ) : (
            <>
              <span className="contents group-hover:hidden">
                {avatarUrl ? (
                  <img src={avatarUrl} alt="" className="w-full h-full object-cover bg-white" />
                ) : (
                  initial
                )}
              </span>
              <Square size={14} className="hidden group-hover:block text-text-secondary" aria-hidden="true" />
            </>
          )}
        </div>

        <div className="min-w-0 flex-1 @2xl:flex @2xl:items-center @2xl:gap-4">
          <div className="flex items-center gap-2 min-w-0 @2xl:w-52 @2xl:shrink-0">
            <span
              className={`text-sm truncate ${
                thread.isRead ? "text-text-secondary" : "font-semibold text-text-primary"
              }`}
            >
              {sender}
            </span>
            {thread.messageCount > 1 && (
              <span className="text-xs text-text-tertiary shrink-0">({thread.messageCount})</span>
            )}
            <span className="ml-auto text-xs text-text-tertiary whitespace-nowrap shrink-0 @2xl:hidden">
              {date}
            </span>
          </div>

          <div className="min-w-0 flex-1 truncate text-sm">
            <span className={thread.isRead ? "text-text-secondary" : "font-medium text-text-primary"}>
              {threadTitle(thread)}
            </span>
            {thread.stickyNote && (
              <span className="ml-2 rounded bg-warning/20 px-1.5 py-0.5 text-xs text-text-primary" title={thread.stickyNote}>
                {thread.stickyNote}
              </span>
            )}
            {emailDensity !== "compact" && thread.snippet && (
              <span className="text-text-tertiary"> — {thread.snippet}</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {showCategoryBadge && category && category !== "Primary" && CATEGORY_COLORS[category] && (
            <span className={`text-[0.625rem] px-1.5 rounded-full leading-normal ${CATEGORY_COLORS[category]}`}>
              {category}
            </span>
          )}
          {accountLabel && (
            <span
              title={accountLabel}
              className="hidden @md:block max-w-32 truncate rounded-full bg-bg-tertiary px-1.5 text-[0.625rem] leading-4 text-text-tertiary"
            >
              {accountLabel}
            </span>
          )}
          {thread.pile === "reply_later" && (
            <span className="text-accent" title="Reply later">
              <CornerUpLeft size={12} />
            </span>
          )}
          {thread.pile === "set_aside" && (
            <span className="text-accent" title="Set aside">
              <SquareStack size={12} />
            </span>
          )}
          {thread.notify && (
            <span className="text-accent" title="Notifying you of replies">
              <BellPlus size={12} />
            </span>
          )}
          {!!thread.mergedCount && (
            <span className="text-text-tertiary" title={`${thread.mergedCount} merged conversation${thread.mergedCount === 1 ? "" : "s"}`}>
              <GitMerge size={12} />
            </span>
          )}
          {hasFollowUp && (
            <span className="text-accent" title="Follow-up reminder set">
              <BellRing size={12} />
            </span>
          )}
          {thread.isMuted && (
            <span className="text-text-tertiary" title="Muted">
              <VolumeX size={12} />
            </span>
          )}
          {thread.isPinned && (
            <span className="text-accent" title="Pinned">
              <Pin size={12} className="fill-current" />
            </span>
          )}
          {thread.hasAttachments && (
            <span className="text-text-tertiary" title="Has attachments">
              <Paperclip size={12} />
            </span>
          )}
          {thread.isStarred && (
            <span className="text-warning" title="Starred">
              <Star size={12} className="fill-current" />
            </span>
          )}
          <span className="hidden @2xl:block w-16 text-right text-xs text-text-tertiary whitespace-nowrap">
            {date}
          </span>
        </div>
      </div>
      {previews && emailDensity !== "compact" && (
        <span className="block pl-11 @2xl:pl-[16.75rem]">
          <AttachmentStrip previews={previews} />
        </span>
      )}
    </button>
    {actionsShown && !hasMultiSelect && !isDragging && <ThreadQuickActions thread={thread} selected={isSelected} />}
    </div>
  );
});
