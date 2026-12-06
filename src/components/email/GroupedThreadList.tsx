import { ListThread } from "./ListThread";
import { memo, useCallback, useMemo, useState } from "react";
import { Archive, Trash2, MailOpen, MailX, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import type { Thread } from "@/stores/threadStore";
import { useAvatar } from "@/hooks/useAvatar";
import { groupRows, groupThreads, type GroupBy, type GroupRow, type ThreadGroup } from "@/utils/threadGrouping";
import { useUIStore } from "@/stores/uiStore";
import { useVirtualRows } from "./useVirtualRows";
import { runBulkThreadAction, unsubscribeFromSender, type BulkAction } from "@/services/bulkThreadActions";

/** Threads rendered per expanded group before "Show more". */
const GROUP_PAGE = 50;

const GROUP_NOUN: Record<Exclude<GroupBy, "none">, string> = { sender: "sender", domain: "domain", subject: "subject", time: "period" };
const GROUP_JOIN: Record<Exclude<GroupBy, "none">, string> = { sender: "from", domain: "from", subject: "in", time: "over" };

const ROW_ESTIMATE: Record<GroupRow["kind"], number> = { summary: 36, group: 48, thread: 76, more: 36 };
/** An open inline thread is far taller than a row; measuring corrects it. */
const EXPANDED_ESTIMATE = 600;

const rowKey = (row: GroupRow) => row.key;
const threadIdOf = (row: GroupRow) => (row.kind === "thread" ? row.thread.id : null);

interface GroupedThreadListProps {
  /** The element that scrolls the list. */
  scrollElement: HTMLElement | null;
  threads: Thread[];
  groupBy: Exclude<GroupBy, "none">;
  selectedThreadId: string | null;
  /** Archive and trash take threads out of this view (false in Trash, All Mail…). */
  archiveRemoves: boolean;
  canTrash: boolean;
  onThreadClick: (thread: Thread) => void;
  onThreadContextMenu: (e: React.MouseEvent, threadId: string) => void;
  followUpThreadIds: Set<string>;
  /** Present in the all-accounts view: account id → address. */
  accountEmails?: Map<string, string>;
}

export function GroupedThreadList({
  scrollElement,
  threads,
  groupBy,
  selectedThreadId,
  archiveRemoves,
  canTrash,
  onThreadClick,
  onThreadContextMenu,
  followUpThreadIds,
  accountEmails,
}: GroupedThreadListProps) {
  const groups = useMemo(() => groupThreads(threads, groupBy), [threads, groupBy]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  /** Threads shown per open group; a group starts at one page each time it opens. */
  const [limits, setLimits] = useState<Map<string, number>>(() => new Map());
  const [status, setStatus] = useState<Map<string, string>>(() => new Map());
  const expandInline = useUIStore((s) => s.readingPanePosition === "hidden");

  const rows = useMemo(
    () => groupRows(groups, expanded, (key) => limits.get(key) ?? GROUP_PAGE, GROUP_PAGE),
    [groups, expanded, limits],
  );
  const openThreadId = expandInline ? selectedThreadId : null;
  const estimateSize = useCallback(
    (row: GroupRow) => (row.kind === "thread" && row.thread.id === openThreadId ? EXPANDED_ESTIMATE : ROW_ESTIMATE[row.kind]),
    [openThreadId],
  );
  const virtualizer = useVirtualRows({ rows, scrollElement, rowKey, estimateSize, threadIdOf, selectedThreadId, openThreadId });

  const toggle = useCallback((key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    setLimits((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
  }, []);

  const showMore = useCallback((key: string) => {
    setLimits((prev) => new Map(prev).set(key, (prev.get(key) ?? GROUP_PAGE) + GROUP_PAGE));
  }, []);

  const setGroupStatus = useCallback((key: string, text: string | null) => {
    setStatus((prev) => {
      const next = new Map(prev);
      if (text) next.set(key, text);
      else next.delete(key);
      return next;
    });
  }, []);

  const handleAction = useCallback(
    async (group: ThreadGroup, action: BulkAction | "unsubscribe") => {
      if (action === "unsubscribe") {
        setGroupStatus(group.key, "Unsubscribing…");
        const ok = await unsubscribeFromSender(group.threads).catch(() => false);
        setGroupStatus(group.key, ok ? "Unsubscribed" : "No unsubscribe link found");
        return;
      }
      const targets = action === "markRead" ? group.threads.filter((t) => !t.isRead) : group.threads;
      if (targets.length === 0) return;
      const removes = action === "trash" || (action === "archive" && archiveRemoves);
      const failed = await runBulkThreadAction(targets, action, removes);
      if (failed > 0) setGroupStatus(group.key, `${failed} failed`);
    },
    [archiveRemoves, setGroupStatus],
  );

  return (
    <div ref={virtualizer.containerRef} className="relative w-full">
      {virtualizer.getVirtualItems().map((item) => {
        const row = rows[item.index]!;
        let content: React.ReactNode;
        switch (row.kind) {
          case "summary":
            content = (
              <div className="px-5 pt-3 pb-1.5 text-[11px] font-medium tracking-wide text-text-tertiary tabular-nums">
                {threads.length.toLocaleString()} conversations {GROUP_JOIN[groupBy]} {groups.length.toLocaleString()} {GROUP_NOUN[groupBy]}{groups.length === 1 ? "" : "s"}
              </div>
            );
            break;
          case "group":
            content = (
              <GroupHeader
                group={row.group}
                isExpanded={row.expanded}
                showAvatar={groupBy === "sender" || groupBy === "domain"}
                canUnsubscribe={groupBy === "sender"}
                canTrash={canTrash}
                status={status.get(row.group.key)}
                onToggle={toggle}
                onAction={handleAction}
              />
            );
            break;
          case "thread":
            content = (
              <div className="pl-5 flow-root">
                <ListThread
                  thread={row.thread}
                  isSelected={row.thread.id === selectedThreadId}
                  onClick={onThreadClick}
                  onContextMenu={onThreadContextMenu}
                  hasFollowUp={followUpThreadIds.has(row.thread.id)}
                  accountLabel={accountEmails?.get(row.thread.accountId)}
                />
              </div>
            );
            break;
          case "more":
            content = <ShowMoreRow groupKey={row.group.key} count={row.next} onShowMore={showMore} />;
            break;
        }
        return (
          <div
            key={item.key}
            ref={virtualizer.measureElement}
            data-index={item.index}
            data-thread-id={row.kind === "thread" ? row.thread.id : undefined}
            className="absolute left-0 w-full"
          >
            {content}
          </div>
        );
      })}
    </div>
  );
}

const ShowMoreRow = memo(function ShowMoreRow({
  groupKey,
  count,
  onShowMore,
}: {
  groupKey: string;
  count: number;
  onShowMore: (groupKey: string) => void;
}) {
  return (
    <div className="pl-5">
      <Button
        variant="ghost"
        onClick={() => onShowMore(groupKey)}
        className="h-auto! justify-start! rounded-md! px-3! py-2! text-[13px]! font-medium! text-accent! hover:text-accent-hover! hover:bg-transparent!"
      >
        Show {count} more
      </Button>
    </div>
  );
});

const GroupHeader = memo(function GroupHeader({
  group,
  isExpanded,
  showAvatar,
  canUnsubscribe,
  canTrash,
  status,
  onToggle,
  onAction,
}: {
  group: ThreadGroup;
  isExpanded: boolean;
  showAvatar: boolean;
  canUnsubscribe: boolean;
  canTrash: boolean;
  status: string | undefined;
  onToggle: (key: string) => void;
  onAction: (group: ThreadGroup, action: BulkAction | "unsubscribe") => Promise<void>;
}) {
  const avatarUrl = useAvatar(showAvatar ? group.email : null);
  const count = group.threads.length;
  // Buttons mount only while hovered or focused: a sender grouping can have hundreds of headers.
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const showActions = hovered || focused;

  const actionButton = (action: BulkAction | "unsubscribe", label: string, Icon: typeof Archive, danger = false) => (
    <IconButton
      label={label}
      icon={<Icon />}
      onClick={(e) => {
        e.stopPropagation();
        return onAction(group, action);
      }}
      className={`size-7! rounded-md! text-text-tertiary! hover:text-text-primary! hover:bg-bg-tertiary! ${danger ? "hover:text-danger!" : ""}`}
    />
  );

  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={isExpanded}
      onClick={() => onToggle(group.key)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onToggle(group.key);
        }
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      // Keyboard focus shows the actions; a click's focus doesn't, so they don't linger after the pointer leaves.
      onFocus={(e) => setFocused(e.currentTarget.matches(":focus-visible") || e.target !== e.currentTarget)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      className="group/header mx-2 my-px flex h-12 items-center gap-3 rounded-lg px-3 cursor-default select-none outline-none transition-colors duration-150 hover:bg-bg-hover focus-visible:bg-bg-hover"
    >
      {showAvatar ? (
        <div className="relative size-8 shrink-0 overflow-hidden rounded-full bg-linear-to-b from-[#a8adb8] to-[#868a95] text-[13px] font-semibold text-white flex items-center justify-center shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)]">
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="size-full object-cover bg-white" />
          ) : (
            (group.title[0] ?? "?").toUpperCase()
          )}
        </div>
      ) : null}
      <div className="flex-1 min-w-0">
        <div className="truncate text-[13px] font-semibold leading-tight text-text-primary">{group.title}</div>
        {(status ?? group.subtitle) && (
          <div className={`mt-0.5 truncate text-[11px] leading-tight ${status ? "text-accent" : "text-text-tertiary"}`}>
            {status ?? group.subtitle}
          </div>
        )}
      </div>
      {showActions ? (
        <div className="flex shrink-0 items-center gap-0.5 animate-[fadeIn_120ms_ease-out]">
          {group.unreadCount > 0 && actionButton("markRead", `Mark ${group.unreadCount} as read`, MailOpen)}
          {canUnsubscribe && actionButton("unsubscribe", "Unsubscribe from this sender", MailX)}
          {actionButton("archive", `Archive all ${count}`, Archive)}
          {canTrash && actionButton("trash", `Move all ${count} to trash`, Trash2, true)}
        </div>
      ) : (
        <div className="flex shrink-0 items-center gap-2 text-[12px] tabular-nums">
          {group.unreadCount > 0 && (
            <span className="flex items-center gap-1.5 font-medium text-accent" aria-label={`${group.unreadCount} unread`}>
              <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
              {group.unreadCount}
            </span>
          )}
          <span className="text-text-tertiary">{count}</span>
        </div>
      )}
      <ChevronRight
        size={13}
        strokeWidth={2.5}
        aria-hidden="true"
        className={`shrink-0 text-text-tertiary/70 transition-transform duration-200 ease-out ${isExpanded ? "rotate-90" : ""}`}
      />
    </div>
  );
});
