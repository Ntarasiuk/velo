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

/** Categories that get a quiet label on the row; Primary goes unlabelled. */
const LABELLED_CATEGORIES = new Set(["Updates", "Promotions", "Social", "Newsletters"]);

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

  // Mail.app selection: the row fills with the accent and every line turns white.
  const on = isSelected || isMultiSelected;
  const primary = on ? "text-white" : "text-text-primary";
  const secondary = on ? "text-white/80" : "text-text-secondary";
  const tertiary = on ? "text-white/70" : "text-text-tertiary";
  const pad = emailDensity === "compact" ? "py-1.5" : emailDensity === "spacious" ? "py-3.5" : "py-2.5";
  const padTop = emailDensity === "compact" ? "pt-1.5" : emailDensity === "spacious" ? "pt-3.5" : "pt-2.5";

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
      className={`group flex w-full items-start pl-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 ${
        isDragging
          ? "opacity-50"
          : on
            ? "bg-accent"
            : actionsShown
              ? "bg-bg-hover"
              : "hover:bg-bg-hover"
      } ${isSpam && !on ? "bg-red-500/8 dark:bg-red-500/10" : ""}`}
    >
      {/* Unread gutter */}
      <span className={`flex w-5 shrink-0 justify-center ${padTop}`} aria-hidden="true">
        <span
          className={`mt-[5px] size-2 rounded-full ${thread.isRead ? "" : on ? "bg-white" : "bg-accent"}`}
        />
      </span>

      <div
        data-row-select
        title="Select"
        className={`${emailDensity === "compact" ? "mt-1.5 size-6 text-[0.625rem]" : emailDensity === "spacious" ? "mt-3.5 size-8 text-xs" : "mt-2.5 size-8 text-xs"} mr-3 flex shrink-0 items-center justify-center overflow-hidden rounded-full font-medium ${
          isMultiSelected ? "bg-white text-accent" : on ? "bg-white/20 text-white" : "bg-bg-tertiary text-text-secondary"
        }`}
      >
        {isMultiSelected ? (
          <Check size={14} strokeWidth={2.5} />
        ) : (
          <>
            <span className="contents group-hover:hidden">
              {avatarUrl ? (
                <img src={avatarUrl} alt="" className="w-full h-full object-cover bg-white" />
              ) : (
                initial
              )}
            </span>
            <Square size={14} className={`hidden group-hover:block ${secondary}`} aria-hidden="true" />
          </>
        )}
      </div>

      {/* Text column. Its bottom edge is the hairline, so the separator starts where the text does.
          Three lines beside the reading pane; one when the list has the window to itself. */}
      <div
        className={`grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-x-2 border-b pr-4 ${pad} @2xl:grid-cols-[13rem_minmax(0,1fr)_auto] @2xl:gap-x-4 ${
          on ? "border-transparent" : "border-border-secondary"
        }`}
      >
        <div className="col-start-1 row-start-1 flex min-w-0 items-baseline gap-1.5">
          <span className={`truncate text-[13px] ${thread.isRead ? "font-medium" : "font-semibold"} ${primary}`}>
            {sender}
          </span>
          {thread.messageCount > 1 && (
            <span className={`shrink-0 text-[12px] tabular-nums ${tertiary}`}>{thread.messageCount}</span>
          )}
        </div>

        <div className="col-start-2 row-start-1 flex shrink-0 items-center gap-1.5 self-center @2xl:col-start-3">
          {showCategoryBadge && category && LABELLED_CATEGORIES.has(category) && (
            <span className={`text-[11px] ${tertiary}`}>{category}</span>
          )}
          {accountLabel && (
            <span title={accountLabel} className={`hidden @md:block max-w-32 truncate text-[11px] ${tertiary}`}>
              {accountLabel}
            </span>
          )}
          <span className={`flex items-center gap-1.5 empty:hidden ${tertiary}`}>
            {thread.pile === "reply_later" && (
              <span title="Reply later">
                <CornerUpLeft size={12} />
              </span>
            )}
            {thread.pile === "set_aside" && (
              <span title="Set aside">
                <SquareStack size={12} />
              </span>
            )}
            {thread.notify && (
              <span title="Notifying you of replies">
                <BellPlus size={12} />
              </span>
            )}
            {!!thread.mergedCount && (
              <span title={`${thread.mergedCount} merged conversation${thread.mergedCount === 1 ? "" : "s"}`}>
                <GitMerge size={12} />
              </span>
            )}
            {hasFollowUp && (
              <span title="Follow-up reminder set">
                <BellRing size={12} />
              </span>
            )}
            {thread.isMuted && (
              <span title="Muted">
                <VolumeX size={12} />
              </span>
            )}
            {thread.isPinned && (
              <span title="Pinned">
                <Pin size={12} className="fill-current" />
              </span>
            )}
            {thread.hasAttachments && (
              <span title="Has attachments">
                <Paperclip size={12} />
              </span>
            )}
          </span>
          {thread.isStarred && (
            <span className={on ? "text-white" : "text-warning"} title="Starred">
              <Star size={11} className="fill-current" />
            </span>
          )}
          <span className={`whitespace-nowrap text-[12px] tabular-nums @2xl:w-16 @2xl:text-right ${tertiary}`}>
            {date}
          </span>
        </div>

        <div className="col-span-2 row-start-2 min-w-0 truncate text-[13px] leading-[18px] @2xl:col-span-1 @2xl:col-start-2 @2xl:row-start-1">
          <span className={primary}>{threadTitle(thread)}</span>
          {thread.stickyNote && (
            <span
              className={`ml-2 rounded px-1.5 py-px text-[11px] ${on ? "bg-white/20 text-white" : "bg-warning/20 text-text-primary"}`}
              title={thread.stickyNote}
            >
              {thread.stickyNote}
            </span>
          )}
          {emailDensity !== "compact" && thread.snippet && (
            <span className={`hidden @2xl:inline ${secondary}`}> — {thread.snippet}</span>
          )}
        </div>

        {emailDensity !== "compact" && thread.snippet && (
          <span
            className={`col-span-2 row-start-3 mt-0.5 line-clamp-2 text-[12px] leading-4 @2xl:hidden ${secondary}`}
          >
            {thread.snippet}
          </span>
        )}

        {previews && emailDensity !== "compact" && (
          <span className="col-span-2 row-start-4 block @2xl:col-start-2 @2xl:row-start-2">
            <AttachmentStrip previews={previews} />
          </span>
        )}
      </div>
    </button>
    {actionsShown && !hasMultiSelect && !isDragging && <ThreadQuickActions thread={thread} selected={isSelected} />}
    </div>
  );
});
