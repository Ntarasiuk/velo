import { ListThread } from "./ListThread";
import { memo, useCallback, useMemo, useState } from "react";
import { CheckCheck, ChevronRight, Flag, Group, Newspaper, Package, Tag, Users, type LucideIcon } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import type { Thread } from "@/stores/threadStore";
import { useUIStore } from "@/stores/uiStore";
import { threadTitle } from "@/utils/threadTitle";
import type { ThreadPreviews } from "@/services/attachments/previews";
import {
  buildStream,
  bundleSenders,
  ruleBundleRows,
  streamRows,
  type BundleCategory,
  type RuleBundle,
  type StreamItem,
  type StreamRow,
  type StreamSection,
} from "@/utils/inboxStream";
import { useVirtualRows } from "./useVirtualRows";
import { runBulkThreadAction } from "@/services/bulkThreadActions";

const BUNDLE_STYLE: Record<BundleCategory, { icon: LucideIcon; label: string; text: string; chip: string }> = {
  Promotions: { icon: Tag, label: "Promos", text: "text-teal-400", chip: "bg-teal-400/15 text-teal-300" },
  Social: { icon: Users, label: "Social", text: "text-rose-400", chip: "bg-rose-400/15 text-rose-300" },
  Updates: { icon: Flag, label: "Updates", text: "text-orange-400", chip: "bg-orange-400/15 text-orange-300" },
  Newsletters: { icon: Newspaper, label: "Newsletters", text: "text-violet-400", chip: "bg-violet-400/15 text-violet-300" },
};

interface InboxStreamProps {
  /** The element that scrolls the list. */
  scrollElement: HTMLElement | null;
  /** Bundles from the user's bundle rules, listed above the stream. */
  ruleBundles?: RuleBundle[];
  onToggleRuleBundle?: (category: string) => void;
  threads: Thread[];
  /** Thread id → category; null turns bundling off. */
  categoryMap: Map<string, string> | null;
  /** Archiving takes threads out of this view, so sections and bundles can be swept. */
  canSweep: boolean;
  selectedThreadId: string | null;
  onThreadClick: (thread: Thread) => void;
  onThreadContextMenu: (e: React.MouseEvent, threadId: string) => void;
  followUpThreadIds: Set<string>;
  accountEmails?: Map<string, string>;
  attachmentPreviews?: Map<string, ThreadPreviews>;
  /** Section by New for you / Previously seen instead of by date. */
  seenSplit?: boolean;
  /** Senders whose threads share one row. */
  bundledSenders?: Set<string>;
}

const SENDER_BUNDLE_STYLE = { icon: Group, text: "text-text-primary", chip: "bg-accent/15 text-accent" };

/** Space under the last row, clear of the floating compose button. */
const STREAM_PADDING_END = 96;

const ROW_ESTIMATE: Record<StreamRow["kind"], number> = {
  ruleBundle: 61,
  ruleBundleThread: 56,
  section: 48,
  thread: 56,
  bundle: 49,
};
/** An open inline thread is far taller than a row; measuring corrects it. */
const EXPANDED_ESTIMATE = 600;

const rowKey = (row: StreamRow) => row.key;
const threadIdOf = (row: StreamRow) =>
  row.kind === "thread" || row.kind === "ruleBundleThread" ? row.thread.id : null;

export function InboxStream({
  scrollElement,
  ruleBundles = NO_RULE_BUNDLES,
  onToggleRuleBundle,
  threads,
  categoryMap,
  canSweep,
  selectedThreadId,
  onThreadClick,
  onThreadContextMenu,
  followUpThreadIds,
  accountEmails,
  attachmentPreviews,
  seenSplit,
  bundledSenders,
}: InboxStreamProps) {
  const sections = useMemo(
    () => buildStream(threads, categoryMap ? (id) => categoryMap.get(id) : null, Date.now(), { seenSplit, bundledSenders }),
    [threads, categoryMap, seenSplit, bundledSenders],
  );
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const expandInline = useUIStore((s) => s.readingPanePosition === "hidden");

  const rows = useMemo(
    () => [...ruleBundleRows(ruleBundles), ...streamRows(sections, expanded)],
    [ruleBundles, sections, expanded],
  );
  const openThreadId = expandInline ? selectedThreadId : null;
  const estimateSize = useCallback(
    (row: StreamRow) => (openThreadId !== null && threadIdOf(row) === openThreadId ? EXPANDED_ESTIMATE : ROW_ESTIMATE[row.kind]),
    [openThreadId],
  );

  const virtualizer = useVirtualRows({
    rows,
    scrollElement,
    rowKey,
    estimateSize,
    threadIdOf,
    selectedThreadId,
    paddingEnd: STREAM_PADDING_END,
  });

  const toggle = useCallback((key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const sweep = useCallback((targets: Thread[]) => {
    void runBulkThreadAction(targets, "archive", true);
  }, []);

  return (
    <div ref={virtualizer.containerRef} className="relative w-full">
      {virtualizer.getVirtualItems().map((item) => {
        const row = rows[item.index]!;
        const threadId = threadIdOf(row);
        return (
          <StreamRowView
            key={item.key}
            index={item.index}
            measureRef={virtualizer.measureElement}
            row={row}
            isSelected={threadId !== null && threadId === selectedThreadId}
            isOpen={threadId !== null && threadId === openThreadId}
            canSweep={canSweep}
            onToggle={toggle}
            onToggleRuleBundle={onToggleRuleBundle}
            onSweep={sweep}
            onThreadClick={onThreadClick}
            onThreadContextMenu={onThreadContextMenu}
            hasFollowUp={threadId !== null && followUpThreadIds.has(threadId)}
            accountLabel={row.kind === "thread" ? accountEmails?.get(row.thread.accountId) : undefined}
            previews={row.kind === "thread" && row.thread.hasAttachments ? attachmentPreviews?.get(row.thread.id) : undefined}
          />
        );
      })}
    </div>
  );
}

const NO_RULE_BUNDLES: RuleBundle[] = [];

/** The stream's centered column; rule bundles above it span the full width. */
const COLUMN = "mx-auto w-full max-w-5xl px-3 @2xl:px-6";

const StreamRowView = memo(function StreamRowView({
  index,
  measureRef,
  row,
  isSelected,
  isOpen,
  canSweep,
  onToggle,
  onToggleRuleBundle,
  onSweep,
  onThreadClick,
  onThreadContextMenu,
  hasFollowUp,
  accountLabel,
  previews,
}: {
  index: number;
  measureRef: (node: HTMLDivElement | null) => void;
  row: StreamRow;
  isSelected: boolean;
  /** This row's thread is open inline and spills past the card's edges. */
  isOpen: boolean;
  canSweep: boolean;
  onToggle: (key: string) => void;
  onToggleRuleBundle?: (category: string) => void;
  onSweep: (threads: Thread[]) => void;
  onThreadClick: (thread: Thread) => void;
  onThreadContextMenu: (e: React.MouseEvent, threadId: string) => void;
  hasFollowUp: boolean;
  accountLabel: string | undefined;
  previews: ThreadPreviews | undefined;
}) {
  const threadId = row.kind === "thread" || row.kind === "ruleBundleThread" ? row.thread.id : undefined;
  let content: React.ReactNode;
  switch (row.kind) {
    case "ruleBundle":
      content = <RuleBundleRow bundle={row.bundle} onToggle={onToggleRuleBundle} />;
      break;
    case "ruleBundleThread":
      content = (
        <div className="pl-4">
          <ListThread
            thread={row.thread}
            isSelected={isSelected}
            onClick={onThreadClick}
            onContextMenu={onThreadContextMenu}
            category={row.category}
            hasFollowUp={hasFollowUp}
          />
        </div>
      );
      break;
    case "section":
      content = (
        <div className={`${COLUMN} pt-4`}>
          <SectionHeader section={row.section} canSweep={canSweep && row.section.key !== "pinned"} onSweep={onSweep} />
        </div>
      );
      break;
    default: {
      // A slice of the section's card: side borders on every row, a divider
      // above each (the card's top edge on the first), rounded ends. Threads
      // after the first in an open bundle get an indented divider instead.
      // The open thread can't be clipped.
      const inset = row.kind === "thread" && row.nested === "rest";
      const card = `flow-root border-x border-border-primary bg-bg-secondary ${inset ? "" : "border-t"} ${
        row.first ? "rounded-t-lg" : ""
      } ${row.last ? "rounded-b-lg border-b" : ""} ${(row.first || row.last) && !isOpen ? "overflow-hidden" : ""}`;
      const thread = row.kind === "thread" && (
        <ListThread
          thread={row.thread}
          isSelected={isSelected}
          onClick={onThreadClick}
          onContextMenu={onThreadContextMenu}
          hasFollowUp={hasFollowUp}
          accountLabel={accountLabel}
          previews={previews}
          wide
        />
      );
      content = (
        <div className={COLUMN}>
          <div className={card}>
            {row.kind === "bundle" ? (
              <BundleRow item={row.item} isExpanded={row.expanded} canSweep={canSweep} onToggle={onToggle} onSweep={onSweep} />
            ) : row.nested ? (
              <div className="flow-root bg-bg-app/60 pl-3 @2xl:pl-6">
                {inset ? <div className="flow-root border-t border-border-primary">{thread}</div> : thread}
              </div>
            ) : (
              thread
            )}
          </div>
        </div>
      );
    }
  }
  return (
    <div ref={measureRef} data-index={index} data-thread-id={threadId} className="absolute left-0 w-full">
      {content}
    </div>
  );
});

const RuleBundleRow = memo(function RuleBundleRow({
  bundle,
  onToggle,
}: {
  bundle: RuleBundle;
  onToggle?: (category: string) => void;
}) {
  return (
    <button
      onClick={() => onToggle?.(bundle.category)}
      className="w-full text-left px-4 py-3 border-b border-border-secondary hover:bg-bg-hover transition-colors flex items-center gap-3"
    >
      <div className="w-9 h-9 rounded-full bg-accent/15 flex items-center justify-center shrink-0">
        <Package size={16} className="text-accent" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-text-primary">{bundle.category}</span>
          <span className="text-xs bg-accent/15 text-accent px-1.5 rounded-full">{bundle.count}</span>
        </div>
        <span className="text-xs text-text-tertiary truncate block mt-0.5">
          {bundle.latestSender && `${bundle.latestSender}: `}
          {bundle.latestSubject ?? ""}
        </span>
      </div>
      <ChevronRight
        size={14}
        className={`text-text-tertiary transition-transform shrink-0 ${bundle.expanded ? "rotate-90" : ""}`}
      />
    </button>
  );
});

const SectionHeader = memo(function SectionHeader({
  section,
  canSweep,
  onSweep,
}: {
  section: StreamSection;
  canSweep: boolean;
  onSweep: (threads: Thread[]) => void;
}) {
  return (
    <div className="flex items-center justify-between h-8 px-1">
      <h3 className="text-xs font-medium text-text-tertiary">{section.title}</h3>
      {canSweep && (
        <IconButton
          label={`Archive all ${section.threads.length} in ${section.title}`}
          icon={<CheckCheck className="size-4" />}
          size="xs"
          onClick={() => onSweep(section.threads)}
        />
      )}
    </div>
  );
});

const BundleRow = memo(function BundleRow({
  item,
  isExpanded,
  canSweep,
  onToggle,
  onSweep,
}: {
  item: StreamItem & { kind: "bundle" | "senderBundle" };
  isExpanded: boolean;
  canSweep: boolean;
  onToggle: (key: string) => void;
  onSweep: (threads: Thread[]) => void;
}) {
  const style =
    item.kind === "bundle"
      ? BUNDLE_STYLE[item.category]
      : { ...SENDER_BUNDLE_STYLE, label: item.name };
  const Icon = style.icon;
  const summary =
    item.kind === "bundle"
      ? bundleSenders(item.threads)
      : item.threads.slice(0, 4).map((t) => threadTitle(t)).join(" · ");
  return (
    <div className="group/bundle flex items-center hover:bg-bg-hover">
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => onToggle(item.key)}
        className="flex flex-1 min-w-0 items-center gap-3 px-4 py-2 text-left"
      >
        <span className={`flex w-8 h-8 items-center justify-center shrink-0 ${style.text}`}>
          <Icon size={18} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 @2xl:flex @2xl:items-center @2xl:gap-4">
          <span className={`block text-sm font-semibold @2xl:w-52 @2xl:shrink-0 ${style.text}`}>
            {style.label}
            <span className="ml-1.5 text-xs font-normal text-text-tertiary">({item.threads.length})</span>
          </span>
          <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">
            {item.unreadCount > 0 && (
              <span className={`shrink-0 rounded px-1.5 text-xs font-medium ${style.chip}`}>
                {item.unreadCount} new
              </span>
            )}
            <span className="truncate text-text-secondary">{summary}</span>
          </span>
        </span>
      </button>
      {canSweep && (
        <span className="pr-3 opacity-0 group-hover/bundle:opacity-100 group-focus-within/bundle:opacity-100">
          <IconButton
            label={`Archive all ${item.threads.length} in ${style.label}`}
            icon={<CheckCheck className="size-4" />}
            size="xs"
            onClick={() => onSweep(item.threads)}
          />
        </span>
      )}
    </div>
  );
});
