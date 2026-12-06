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

const ROW_ESTIMATE: Record<GroupRow["kind"], number> = { summary: 29, group: 52, thread: 56, more: 37 };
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
  const virtualizer = useVirtualRows({ rows, scrollElement, rowKey, estimateSize, threadIdOf, selectedThreadId });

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
              <div className="px-4 py-1.5 text-xs text-text-tertiary border-b border-border-secondary">
                {groups.length.toLocaleString()} {GROUP_NOUN[groupBy]}{groups.length === 1 ? "" : "s"} · {threads.length.toLocaleString()} conversations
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
              <div className="pl-4 flow-root">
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
    <div className="pl-4">
      <Button
        variant="ghost"
        onClick={() => onShowMore(groupKey)}
        className="w-full h-auto! justify-start! rounded-none! px-4! py-2! font-normal! text-accent! hover:text-accent! border-b border-border-secondary"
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
      className={`text-text-secondary! hover:bg-bg-tertiary! ${danger ? "hover:text-danger!" : ""}`}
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
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      className="w-full flex items-center gap-3 px-4 py-2.5 border-b border-border-secondary hover:bg-bg-hover cursor-pointer select-none"
    >
      <ChevronRight
        size={14}
        className={`text-text-tertiary transition-transform shrink-0 ${isExpanded ? "rotate-90" : ""}`}
      />
      {showAvatar && (
        <div className="w-7 h-7 rounded-full bg-text-tertiary text-white text-xs font-medium flex items-center justify-center shrink-0 overflow-hidden">
          {avatarUrl ? (
            <img src={avatarUrl} alt="" className="w-full h-full object-cover bg-white" />
          ) : (
            (group.title[0] ?? "?").toUpperCase()
          )}
        </div>
      )}
      <div className="flex-1 min-w-0">
        <div className={`text-sm truncate ${group.unreadCount > 0 ? "font-semibold text-text-primary" : "text-text-secondary"}`}>
          {group.title}
        </div>
        {(status ?? group.subtitle) && (
          <div className="text-xs text-text-tertiary truncate">{status ?? group.subtitle}</div>
        )}
      </div>
      {showActions && (
        <div className="flex items-center shrink-0">
          {group.unreadCount > 0 && actionButton("markRead", `Mark ${group.unreadCount} as read`, MailOpen)}
          {canUnsubscribe && actionButton("unsubscribe", "Unsubscribe from this sender", MailX)}
          {actionButton("archive", `Archive all ${count}`, Archive)}
          {canTrash && actionButton("trash", `Move all ${count} to trash`, Trash2, true)}
        </div>
      )}
      <span className="text-xs text-text-tertiary shrink-0 bg-bg-tertiary rounded-full px-2 py-0.5 tabular-nums">
        {group.unreadCount > 0 ? `${group.unreadCount} / ${count}` : count}
      </span>
    </div>
  );
});
