import { ListThread } from "./ListThread";
import { memo, useCallback, useMemo, useState } from "react";
import { CheckCheck, Flag, Group, Newspaper, Tag, Users, type LucideIcon } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import type { Thread } from "@/stores/threadStore";
import { useUIStore } from "@/stores/uiStore";
import { threadTitle } from "@/utils/threadTitle";
import type { ThreadPreviews } from "@/services/attachments/previews";
import {
  buildStream,
  bundleSenders,
  type BundleCategory,
  type StreamItem,
  type StreamSection,
} from "@/utils/inboxStream";
import { runBulkThreadAction } from "@/services/bulkThreadActions";

const BUNDLE_STYLE: Record<BundleCategory, { icon: LucideIcon; label: string; text: string; chip: string }> = {
  Promotions: { icon: Tag, label: "Promos", text: "text-teal-400", chip: "bg-teal-400/15 text-teal-300" },
  Social: { icon: Users, label: "Social", text: "text-rose-400", chip: "bg-rose-400/15 text-rose-300" },
  Updates: { icon: Flag, label: "Updates", text: "text-orange-400", chip: "bg-orange-400/15 text-orange-300" },
  Newsletters: { icon: Newspaper, label: "Newsletters", text: "text-violet-400", chip: "bg-violet-400/15 text-violet-300" },
};

interface InboxStreamProps {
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

export function InboxStream({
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

  const renderThread = (thread: Thread) => (
    <div key={thread.id} data-thread-id={thread.id}>
      <ListThread
        thread={thread}
        isSelected={thread.id === selectedThreadId}
        onClick={onThreadClick}
        onContextMenu={onThreadContextMenu}
        hasFollowUp={followUpThreadIds.has(thread.id)}
        accountLabel={accountEmails?.get(thread.accountId)}
        previews={thread.hasAttachments ? attachmentPreviews?.get(thread.id) : undefined}
        wide
      />
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-5xl px-3 @2xl:px-6 pb-24">
      {sections.map((section) => (
        <section key={section.key} aria-label={section.title} className="mt-4">
          <SectionHeader section={section} canSweep={canSweep && section.key !== "pinned"} onSweep={sweep} />
          {/* The open thread widens past the card's edges, so that card can't clip. */}
          <div
            className={`rounded-lg border border-border-primary bg-bg-secondary divide-y divide-border-primary ${
              expandInline && selectedThreadId && section.threads.some((t) => t.id === selectedThreadId)
                ? "overflow-visible"
                : "overflow-hidden"
            }`}
          >
            {section.items.map((item) =>
              item.kind === "thread" ? (
                renderThread(item.thread)
              ) : (
                <div key={item.key}>
                  <BundleRow
                    item={item}
                    isExpanded={expanded.has(item.key)}
                    canSweep={canSweep}
                    onToggle={toggle}
                    onSweep={sweep}
                  />
                  {expanded.has(item.key) && (
                    <div className="border-t border-border-primary bg-bg-app/60 divide-y divide-border-primary pl-3 @2xl:pl-6">
                      {item.threads.map(renderThread)}
                    </div>
                  )}
                </div>
              ),
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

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
