import { useEffect, useCallback, useMemo, useRef, useState, memo } from "react";
import { CSSTransition } from "react-transition-group";
import { GroupedThreadList } from "../email/GroupedThreadList";
import { InboxStream } from "../email/InboxStream";
import { getAttachmentPreviews, type ThreadPreviews } from "@/services/attachments/previews";
import { runBulkThreadAction, type BulkAction } from "@/services/bulkThreadActions";
import { Checkbox } from "../ui/Checkbox";
import { InboxCategoryTabs } from "../email/CategoryTabs";
import { SearchBar } from "../search/SearchBar";
import { EmailListSkeleton } from "../ui/Skeleton";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useThreadStore, focusThreadAccount, type Thread } from "@/stores/threadStore";
import { useAccountStore } from "@/stores/accountStore";
import { useUIStore } from "@/stores/uiStore";
import { useActiveLabel, useSelectedThreadId, useActiveCategory } from "@/hooks/useRouteNavigation";
import { navigateToThread, navigateToLabel } from "@/router/navigate";
import { getThreadsForAccount, getThreadsForCategory } from "@/services/db/threads";
import { getCategoriesForThreads } from "@/services/db/threadCategories";
import { getActiveFollowUpThreadIds } from "@/services/db/followUpReminders";
import { getBundleRules, getHeldThreadIds, getBundleSummaries, type DbBundleRule } from "@/services/db/bundleRules";
import type { RuleBundle } from "@/utils/inboxStream";
import { getGmailClient } from "@/services/gmail/tokenManager";
import { useLabelStore } from "@/stores/labelStore";
import { useSmartFolderStore } from "@/stores/smartFolderStore";
import { useContextMenuStore } from "@/stores/contextMenuStore";
import { useComposerStore } from "@/stores/composerStore";
import { getMessagesForThread } from "@/services/db/messages";
import { getSmartFolderUnreadQuery, type SmartFolderRow } from "@/services/search/smartFolderQuery";
import { getDb } from "@/services/db/connection";
import type { Pile } from "@/services/db/threadExtras";
import { getBundledSenders } from "@/services/db/senderRules";
import { mergeThreads } from "@/services/threadExtrasActions";
import { idsSignature, queryKeys, type ThreadViewKey } from "@/services/query/keys";
import { applyThreadChange, threadKey } from "@/services/threads/threadCollections";
import { PAGE_SIZE } from "@/services/threads/threadViewQuery";
import { useThreadList } from "@/hooks/useThreadList";
import { GitMerge, RefreshCw, MailCheck } from "lucide-react";
import { refreshMail } from "@/services/gmail/syncManager";
import { navigateToLabel as goTo } from "@/router/navigate";
import { Archive, Trash2, X, Ban, Filter, FolderSearch, Pencil, Mail, MailOpen } from "lucide-react";
import { Tooltip } from "../ui/Tooltip";
import { EmptyState } from "../ui/EmptyState";
import { Button as UiButton } from "@ui-sdk/react/button";
import { IconButton } from "../ui/IconButton";
import { Select, type SelectOption } from "../ui/Select";
import { useShortcutLabel } from "@/hooks/useShortcutLabel";
import {
  InboxClearIllustration,
  NoSearchResultsIllustration,
  NoAccountIllustration,
  GenericEmptyIllustration,
} from "../ui/illustrations";

const NO_RULE_BUNDLES: RuleBundle[] = [];
const NO_CATEGORIES = new Map<string, string>();
const NO_IDS = new Set<string>();
const NO_PREVIEWS = new Map<string, ThreadPreviews>();
const NO_BUNDLES: { rules: DbBundleRule[]; summaries: Map<string, BundleSummary> } = { rules: [], summaries: new Map() };
type BundleSummary = { count: number; latestSubject: string | null; latestSender: string | null };

/** One number per search result set, so its query key stays small. */
const searchTokens = new WeakMap<ReadonlySet<string>, number>();
let nextSearchToken = 0;
function searchToken(ids: ReadonlySet<string>): number {
  let token = searchTokens.get(ids);
  if (token === undefined) {
    token = ++nextSearchToken;
    searchTokens.set(ids, token);
  }
  return token;
}

const READ_FILTER_OPTIONS: SelectOption<"all" | "unread" | "read">[] = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "read", label: "Read" },
];

type GroupChoice = "none" | "seen" | "sender" | "domain" | "subject" | "time";
const GROUP_BY_OPTIONS: SelectOption<GroupChoice>[] = [
  { value: "none", label: "No grouping" },
  { value: "seen", label: "New for you" },
  { value: "sender", label: "By sender" },
  { value: "domain", label: "By domain" },
  { value: "subject", label: "By subject" },
  { value: "time", label: "By time" },
];
const MARK_ALL_LIMIT = 20000;

// Map sidebar labels to Gmail label IDs
const LABEL_MAP: Record<string, string> = {
  inbox: "INBOX",
  starred: "STARRED",
  sent: "SENT",
  drafts: "DRAFT",
  trash: "TRASH",
  spam: "SPAM",
  snoozed: "SNOOZED",
  all: "", // no filter
  // Local piles, not mailbox labels: loaded from thread_extras.
  "reply-later": "",
  "set-aside": "",
  "needs-you": "",
};

const PILES: Record<string, Pile | "needs_you"> = { "reply-later": "reply_later", "set-aside": "set_aside", "needs-you": "needs_you" };
const VIEW_TITLES: Record<string, string> = { "reply-later": "Reply Later", "set-aside": "Set Aside", "needs-you": "Needs You", all: "All Mail" };

export function EmailList({ width, listRef }: { width?: number; listRef?: React.Ref<HTMLDivElement> }) {
  const threads = useThreadStore((s) => s.threads);
  const selectedThreadId = useSelectedThreadId();
  const selectedThreadIds = useThreadStore((s) => s.selectedThreadIds);
  const shortcutLabel = useShortcutLabel();
  const clearMultiSelect = useThreadStore((s) => s.clearMultiSelect);
  const selectAll = useThreadStore((s) => s.selectAll);
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const accounts = useAccountStore((s) => s.accounts);
  const unifiedInbox = useAccountStore((s) => s.unifiedInbox);
  const activeLabel = useActiveLabel();
  const smartFolders = useSmartFolderStore((s) => s.folders);
  // Detect smart folder mode
  const isSmartFolder = activeLabel.startsWith("smart-folder:");
  const smartFolderId = isSmartFolder ? activeLabel.replace("smart-folder:", "") : null;
  const activeSmartFolder = smartFolderId ? smartFolders.find((f) => f.id === smartFolderId) ?? null : null;
  // System folders and shared smart folders can span accounts; custom labels belong to one.
  const isUnified = unifiedInbox && accounts.length > 1
    && (LABEL_MAP[activeLabel] !== undefined || (activeSmartFolder !== null && activeSmartFolder.accountId === null));
  // null = every account. Stays null while the active account follows the selected thread.
  const listAccountId = isUnified ? null : activeAccountId;
  const hasAccount = activeAccountId !== null;
  const accountEmails = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.email])),
    [accounts],
  );
  const readFilter = useUIStore((s) => s.readFilter);
  const setReadFilter = useUIStore((s) => s.setReadFilter);
  const groupBy = useUIStore((s) => s.groupBy);
  const setGroupBy = useUIStore((s) => s.setGroupBy);
  const newForYou = useUIStore((s) => s.newForYou);
  const setNewForYou = useUIStore((s) => s.setNewForYou);
  const pile = PILES[activeLabel] ?? null;
  const readingPanePosition = useUIStore((s) => s.readingPanePosition);
  const userLabels = useLabelStore((s) => s.labels);

  const inboxViewMode = useUIStore((s) => s.inboxViewMode);
  const routerCategory = useActiveCategory();

  // In split mode, use the router's category; in unified mode, always use "All"
  const activeCategory = inboxViewMode === "split" ? routerCategory : "All";
  const setActiveCategory = useCallback((cat: string) => {
    if (inboxViewMode === "split") navigateToLabel("inbox", { category: cat });
  }, [inboxViewMode]);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  // The lists virtualize against this element, so they re-render once it exists.
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);
  const attachScrollContainer = useCallback((node: HTMLDivElement | null) => {
    scrollContainerRef.current = node;
    setScrollElement(node);
  }, []);
  const [expandedBundles, setExpandedBundles] = useState<Set<string>>(() => new Set());
  const searchThreadIds = useThreadStore((s) => s.searchThreadIds);
  const searchQuery = useThreadStore((s) => s.searchQuery);
  const isGrouped = groupBy !== "none";
  // Select-all needs every conversation in the folder loaded, the same as grouping does.
  const [loadAll, setLoadAll] = useState(false);
  const selectAfterLoad = useRef(false);
  const full = isGrouped || loadAll;

  // The list on screen, as a query key. A search owns the list until it is cleared.
  const view = useMemo<ThreadViewKey | null>(() => {
    if (!hasAccount) return null;
    if (searchThreadIds !== null) {
      return { kind: "search", accountId: listAccountId, hits: searchToken(searchThreadIds), readFilter };
    }
    if (isSmartFolder) {
      return activeSmartFolder
        ? { kind: "smartFolder", accountId: listAccountId, folderId: activeSmartFolder.id, query: activeSmartFolder.query, readFilter, full }
        : null;
    }
    if (pile) return { kind: "pile", accountId: listAccountId, pile, readFilter };
    // Server-side category filtering for inbox
    if (activeLabel === "inbox" && activeCategory !== "All") {
      return { kind: "category", accountId: listAccountId, category: activeCategory, readFilter, unreadFirst: newForYou, full };
    }
    return { kind: "label", accountId: listAccountId, labelId: LABEL_MAP[activeLabel] ?? activeLabel, readFilter, unreadFirst: newForYou, full };
  }, [hasAccount, searchThreadIds, listAccountId, readFilter, isSmartFolder, activeSmartFolder, full, pile, activeLabel, activeCategory, newForYou]);

  const list = useThreadList(view, searchThreadIds ?? undefined);
  const isLoading = list.isLoading;
  const hasMore = list.hasNextPage;
  const loadingMore = list.isFetchingNextPage;

  const openMenu = useContextMenuStore((s) => s.openMenu);
  const multiSelectCount = selectedThreadIds.size;

  const openComposer = useComposerStore((s) => s.openComposer);
  const multiSelectBarRef = useRef<HTMLDivElement>(null);

  const handleThreadContextMenu = useCallback((e: React.MouseEvent, threadId: string) => {
    e.preventDefault();
    focusThreadAccount(threadId);
    openMenu("thread", { x: e.clientX, y: e.clientY }, { threadId });
  }, [openMenu]);

  const handleDraftClick = useCallback(async (thread: Thread) => {
    focusThreadAccount(thread.id);
    const draftAccountId = thread.accountId;
    try {
      const messages = await getMessagesForThread(draftAccountId, thread.id);
      // Get the last message (the draft)
      const draftMsg = messages[messages.length - 1];
      if (!draftMsg) return;

      // Look up the Gmail draft ID so auto-save can update the existing draft
      let draftId: string | null = null;
      try {
        const client = await getGmailClient(draftAccountId);
        const drafts = await client.listDrafts();
        const match = drafts.find((d) => d.message.id === draftMsg.id);
        if (match) draftId = match.id;
      } catch {
        // If we can't get draft ID, composer will create a new draft on save
      }

      const to = draftMsg.to_addresses
        ? draftMsg.to_addresses.split(",").map((a) => a.trim()).filter(Boolean)
        : [];
      const cc = draftMsg.cc_addresses
        ? draftMsg.cc_addresses.split(",").map((a) => a.trim()).filter(Boolean)
        : [];
      const bcc = draftMsg.bcc_addresses
        ? draftMsg.bcc_addresses.split(",").map((a) => a.trim()).filter(Boolean)
        : [];

      openComposer({
        mode: "new",
        to,
        cc,
        bcc,
        subject: draftMsg.subject ?? "",
        bodyHtml: draftMsg.body_html ?? draftMsg.body_text ?? "",
        threadId: thread.id,
        draftId,
      });
    } catch (err) {
      console.error("Failed to open draft:", err);
    }
  }, [openComposer]);

  const handleThreadClick = useCallback((thread: Thread) => {
    if (activeLabel === "drafts") {
      handleDraftClick(thread);
    } else {
      navigateToThread(thread.id);
    }
  }, [activeLabel, handleDraftClick]);

  const [bulkStatus, setBulkStatus] = useState<string | null>(null);

  /**
   * Every unread conversation in this view, not just the loaded page.
   * Only ids are needed, so rows are not mapped into full threads.
   */
  const markAllRead = useCallback(async (onProgress: (done: number, total: number) => void): Promise<number> => {
    type Ref = { account_id: string; id: string };
    let refs: Ref[];
    const { searchThreadIds: searching, threads: loaded } = useThreadStore.getState();
    if (searching !== null || pile) {
      refs = loaded.filter((t) => !t.isRead).map((t) => ({ account_id: t.accountId, id: t.id }));
    } else if (isSmartFolder && activeSmartFolder) {
      const { sql, params } = getSmartFolderUnreadQuery(activeSmartFolder.query, listAccountId, MARK_ALL_LIMIT);
      const rows = await (await getDb()).select<SmartFolderRow[]>(sql, params);
      refs = rows.map((r) => ({ account_id: r.account_id, id: r.thread_id }));
    } else {
      refs = activeLabel === "inbox" && activeCategory !== "All"
        ? await getThreadsForCategory(listAccountId, activeCategory, MARK_ALL_LIMIT, 0, "unread")
        : await getThreadsForAccount(listAccountId, (LABEL_MAP[activeLabel] ?? activeLabel) || undefined, MARK_ALL_LIMIT, 0, "unread");
    }
    const unique = new Map(refs.map((r) => [`${r.account_id}:${r.id}`, r]));
    const targets = [...unique.values()].map((r) => ({ accountId: r.account_id, id: r.id }) as Thread);
    if (targets.length === 0) return 0;
    // Show them read at once; the server catches up as each one goes through.
    applyThreadChange({ keys: targets.map((t) => threadKey(t.accountId, t.id)), update: (d) => { d.isRead = true; } });
    await runBulkThreadAction(targets, "markRead", false, onProgress);
    window.dispatchEvent(new Event("velo-sync-done"));
    return targets.length;
  }, [pile, isSmartFolder, activeSmartFolder, activeLabel, activeCategory, listAccountId]);

  const runBulk = async (action: BulkAction) => {
    const { selectedThreadIds: ids, threadMap } = useThreadStore.getState();
    let targets = [...ids].map((id) => threadMap.get(id)).filter((t): t is Thread => !!t);
    if (action === "markRead") targets = targets.filter((t) => !t.isRead);
    if (action === "markUnread") targets = targets.filter((t) => t.isRead);
    if (targets.length === 0) return;
    // Read state changes keep the rows; everything else takes them out of this view.
    const removes = action !== "markRead" && action !== "markUnread" && !(action === "archive" && activeLabel !== "inbox");
    setBulkStatus(`Working on ${targets.length}…`);
    const failed = await runBulkThreadAction(targets, action, removes);
    if (!removes) clearMultiSelect();
    setBulkStatus(failed > 0 ? `${failed} of ${targets.length} failed` : null);
  };

  // The list's live query already applies the search, the read filter and the category.
  const filteredThreads = threads;

  // Row extras keyed by the loaded ids: they refetch only when the set of rows changes.
  const threadIdKey = useMemo(() => threads.map((t) => t.id).join(","), [threads]);
  const idsSig = useMemo(() => idsSignature(threadIdKey), [threadIdKey]);
  const isInbox = activeLabel === "inbox";
  const isAllCategory = activeCategory === "All";
  const hasRows = threadIdKey !== "";

  const categoriesQuery = useQuery({
    queryKey: queryKeys.threads.categoriesOf(listAccountId, idsSig),
    queryFn: () => getCategoriesForThreads(listAccountId, threadIdKey.split(",")),
    enabled: hasAccount && isInbox && isAllCategory && hasRows,
    placeholderData: keepPreviousData,
  });
  const categoryMap = isInbox && isAllCategory && hasRows ? categoriesQuery.data ?? NO_CATEGORIES : NO_CATEGORIES;

  const followUpsQuery = useQuery({
    queryKey: queryKeys.threads.followUpsOf(listAccountId, idsSig),
    queryFn: () => getActiveFollowUpThreadIds(listAccountId, threadIdKey.split(",")).catch(() => new Set<string>()),
    enabled: hasAccount && hasRows,
    placeholderData: keepPreviousData,
  });
  const followUpThreadIds = hasRows ? followUpsQuery.data ?? NO_IDS : NO_IDS;

  // Attachment previews, only for threads that have attachments
  const previewsQuery = useQuery({
    queryKey: queryKeys.threads.previewsOf(idsSig),
    queryFn: () =>
      getAttachmentPreviews(useThreadStore.getState().threads.filter((t) => t.hasAttachments).map((t) => t.id))
        .catch(() => new Map<string, ThreadPreviews>()),
    enabled: hasAccount,
    placeholderData: keepPreviousData,
  });
  const attachmentPreviews = previewsQuery.data ?? NO_PREVIEWS;

  // Bundle rules + held threads (only for a single account's inbox)
  const bundleAccountId = isInbox && hasAccount ? listAccountId : null;
  const bundlesQuery = useQuery({
    queryKey: queryKeys.bundles.rules(bundleAccountId ?? ""),
    queryFn: async () => {
      const rules = (await getBundleRules(bundleAccountId!).catch(() => [])).filter((r) => r.is_bundled);
      // Batch-fetch all summaries in 2 queries instead of 2N
      const summaries: Map<string, BundleSummary> = rules.length > 0
        ? await getBundleSummaries(bundleAccountId!, rules.map((r) => r.category)).catch(() => new Map())
        : new Map();
      return { rules, summaries };
    },
    enabled: bundleAccountId !== null,
  });
  const { rules: bundleRules, summaries: bundleSummaries } = bundleAccountId ? bundlesQuery.data ?? NO_BUNDLES : NO_BUNDLES;
  const heldQuery = useQuery({
    queryKey: queryKeys.bundles.held(bundleAccountId ?? ""),
    queryFn: () => getHeldThreadIds(bundleAccountId!).catch(() => new Set<string>()),
    enabled: bundleAccountId !== null,
  });
  const heldThreadIds = bundleAccountId ? heldQuery.data ?? NO_IDS : NO_IDS;

  // Per-sender bundles follow changes made elsewhere (context menu, thread view).
  const bundledSendersQuery = useQuery({
    queryKey: queryKeys.bundles.senders(),
    queryFn: () => getBundledSenders().catch(() => new Set<string>()),
  });
  const bundledSenders = bundledSendersQuery.data ?? NO_IDS;

  // Pre-compute bundled category Set for O(1) lookups in filter
  const bundledCategorySet = useMemo(
    () => new Set(bundleRules.map((r) => r.category)),
    [bundleRules],
  );

  // Memoize visible threads (excludes bundled/held threads in "All" inbox view)
  const visibleThreads = useMemo(() => {
    if (activeLabel !== "inbox" || activeCategory !== "All") return filteredThreads;
    return filteredThreads.filter((t) => {
      const cat = categoryMap.get(t.id);
      if (cat && bundledCategorySet.has(cat)) return false;
      if (heldThreadIds.has(t.id)) return false;
      return true;
    });
  }, [filteredThreads, activeLabel, activeCategory, categoryMap, bundledCategorySet, heldThreadIds]);

  // Rule bundles listed above the stream in the "All" inbox, with the threads of open ones.
  const ruleBundles = useMemo<RuleBundle[]>(() => {
    if (activeLabel !== "inbox" || activeCategory !== "All" || bundleRules.length === 0) return NO_RULE_BUNDLES;
    return bundleRules.flatMap((rule) => {
      const summary = bundleSummaries.get(rule.category);
      if (!summary || summary.count === 0) return [];
      const expanded = expandedBundles.has(rule.category);
      return [{
        category: rule.category,
        count: summary.count,
        latestSender: summary.latestSender,
        latestSubject: summary.latestSubject,
        expanded,
        threads: expanded ? filteredThreads.filter((t) => categoryMap.get(t.id) === rule.category) : [],
      }];
    });
  }, [activeLabel, activeCategory, bundleRules, bundleSummaries, expandedBundles, filteredThreads, categoryMap]);

  const toggleRuleBundle = useCallback((category: string) => {
    setExpandedBundles((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  }, []);

  const clearSearch = useThreadStore((s) => s.clearSearch);
  const bundleInStream = activeLabel === "inbox" && activeCategory === "All" && searchThreadIds === null;

  const { fetchNextPage } = list;
  const loadMore = useCallback(() => {
    if (!hasMore || loadingMore) return;
    void fetchNextPage().catch((err: unknown) => console.error("Failed to load more threads:", err));
  }, [hasMore, loadingMore, fetchNextPage]);

  // Leaving the folder, account or category ends the search.
  useEffect(() => {
    clearSearch();
    clearMultiSelect();
    setLoadAll(false);
    setBulkStatus(null);
  }, [activeLabel, activeCategory, listAccountId, clearSearch, clearMultiSelect]);

  const selectEverything = () => {
    // Search results and grouped views are already fully loaded.
    if (hasMore) {
      selectAfterLoad.current = true;
      setLoadAll(true);
    } else {
      selectAll();
    }
  };

  // Select-all waits for the whole folder; the store already holds it when the query settles.
  // Fetch state is read only while waiting, so background refetches don't re-render the list otherwise.
  const fullLoaded = loadAll && selectAfterLoad.current ? list.isSuccess && !list.isFetching : false;
  useEffect(() => {
    if (!fullLoaded || !selectAfterLoad.current) return;
    selectAfterLoad.current = false;
    useThreadStore.getState().selectAll();
  }, [fullLoaded]);

  // Infinite scroll: load more when near bottom
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const handleScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = container;
      if (scrollHeight - scrollTop - clientHeight < 200) {
        loadMore();
      }
    };

    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => container.removeEventListener("scroll", handleScroll);
  }, [loadMore]);

  return (
    <div
      ref={listRef}
      className={`relative @container flex flex-col bg-bg-primary ${
        readingPanePosition === "right"
          ? "min-w-[240px] shrink-0"
          : readingPanePosition === "bottom"
            ? "w-full border-b border-border-secondary h-[40%] min-h-[200px]"
            : "w-full flex-1"
      }`}
      style={readingPanePosition === "right" && width ? { width } : undefined}
    >
      {/* Header: title, search, filters */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 shrink-0 border-b border-border-secondary bg-bg-primary">
        <Checkbox
          aria-label="Select all conversations"
          checked={multiSelectCount > 0 && multiSelectCount >= filteredThreads.length}
          indeterminate={multiSelectCount > 0 && multiSelectCount < filteredThreads.length}
          onCheckedChange={(checked) => (checked ? selectEverything() : clearMultiSelect())}
        />
        <div className="min-w-0 flex-1 @3xl:flex-none @3xl:w-44">
          <h2 className="text-[15px] font-semibold leading-5 tracking-[-0.01em] text-text-primary capitalize flex items-center gap-1.5 truncate">
            {isSmartFolder && <FolderSearch size={14} className="text-text-tertiary shrink-0" />}
            {isSmartFolder
              ? activeSmartFolder?.name ?? "Smart Folder"
              : activeLabel === "inbox" && inboxViewMode === "split" && activeCategory !== "All"
                ? `Inbox — ${activeCategory}`
                : LABEL_MAP[activeLabel] !== undefined
                  ? VIEW_TITLES[activeLabel] ?? activeLabel
                  : userLabels.find((l) => l.id === activeLabel)?.name ?? activeLabel}
          </h2>
          <span className="block text-[11px] leading-4 tabular-nums text-text-tertiary truncate">
            {isUnified ? "All accounts · " : ""}{filteredThreads.length} conversation{filteredThreads.length !== 1 ? "s" : ""}
          </span>
        </div>
        <div className="order-last basis-full min-w-0 @3xl:order-none @3xl:basis-0 @3xl:flex-1 @3xl:mx-auto @3xl:max-w-xl">
          <SearchBar />
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
        <RefreshButton />
        {activeLabel !== "drafts" && activeLabel !== "sent" && <MarkAllReadButton run={markAllRead} />}
        <Select
          aria-label="Filter by read status"
          options={READ_FILTER_OPTIONS}
          value={readFilter}
          onValueChange={setReadFilter}
          className={POPUP_BUTTON}
        />
        <Select
          aria-label="Group conversations"
          options={GROUP_BY_OPTIONS}
          value={newForYou && groupBy === "none" ? "seen" : groupBy}
          className={POPUP_BUTTON}
          onValueChange={(choice: GroupChoice) => {
            setNewForYou(choice === "seen");
            setGroupBy(choice === "seen" ? "none" : choice);
          }}
        />
        {activeLabel === "reply-later" && filteredThreads.length > 0 && (
          <UiButton
            onClick={() => {
              useUIStore.getState().setFocusReply(true);
              goTo("reply-later", { threadId: filteredThreads[0]!.id });
            }}
            className="ml-1 h-7 px-3 rounded-md text-[13px] font-medium border-0 bg-accent text-white hover:bg-accent-hover"
          >
            Focus & Reply
          </UiButton>
        )}
        </div>
      </div>

      {/* Category tabs (inbox + split mode only) */}
      {activeLabel === "inbox" && inboxViewMode === "split" && (
        <InboxCategoryTabs
          activeCategory={activeCategory}
          onCategoryChange={setActiveCategory}
          accountId={listAccountId}
        />
      )}

      {/* Multi-select action bar */}
      <CSSTransition nodeRef={multiSelectBarRef} in={multiSelectCount > 0} timeout={150} classNames="slide-down" unmountOnExit>
        <div ref={multiSelectBarRef} className="pl-4 pr-2 h-9 shrink-0 border-b border-border-secondary bg-bg-secondary flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[12px] font-medium tabular-nums text-text-primary whitespace-nowrap">
              {multiSelectCount} selected
            </span>
            {(hasMore || multiSelectCount < filteredThreads.length) && (
              <UiButton
                onClick={selectEverything}
                className="h-auto p-0 border-0 bg-transparent text-[12px] font-normal text-accent hover:text-accent-hover transition-colors truncate"
              >
                {hasMore ? "Select all in this folder" : `Select all ${filteredThreads.length}`}
              </UiButton>
            )}
            {bulkStatus && <span role="status" className="text-[12px] text-text-secondary truncate">{bulkStatus}</span>}
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            {activeLabel === "inbox" && (
              <IconButton label="Archive selected" shortcut={shortcutLabel("action.archive")} icon={<Archive className="size-4" />} onClick={() => runBulk("archive")} />
            )}
            <IconButton
              label={activeLabel === "trash" ? "Delete selected forever" : "Delete selected"}
              shortcut={shortcutLabel("action.delete")}
              icon={<Trash2 className="size-4" />}
              onClick={() => runBulk(activeLabel === "trash" ? "deleteForever" : "trash")}
            />
            <IconButton label="Mark selected as read" icon={<MailOpen className="size-4" />} onClick={() => runBulk("markRead")} />
            <IconButton label="Mark selected as unread" icon={<Mail className="size-4" />} onClick={() => runBulk("markUnread")} />
            <IconButton
              label={activeLabel === "spam" ? "Not spam" : "Report spam"}
              icon={<Ban className="size-4" />}
              onClick={() => runBulk(activeLabel === "spam" ? "notSpam" : "spam")}
            />
            {multiSelectCount > 1 && (
              <IconButton
                label="Merge selected into one conversation"
                icon={<GitMerge className="size-4" />}
                onClick={async () => {
                  const { selectedThreadIds: ids, threads: all } = useThreadStore.getState();
                  // List order: the newest selected conversation becomes the target.
                  const picked = all.filter((t) => ids.has(t.id));
                  if (picked.length < 2) return;
                  const count = await mergeThreads(picked[0]!, picked.slice(1));
                  clearMultiSelect();
                  setBulkStatus(count > 0 ? null : "Only conversations in the same account can be merged");
                }}
              />
            )}
            <IconButton label="Clear selection" icon={<X className="size-4" />} onClick={clearMultiSelect} />
          </div>
        </div>
      </CSSTransition>

      {/* Thread list */}
      <div ref={attachScrollContainer} className="flex-1 overflow-y-auto">
        {isLoading && threads.length === 0 ? (
          <EmailListSkeleton />
        ) : filteredThreads.length === 0 && (isGrouped || bundleRules.length === 0) ? (
          <EmptyStateForContext
            searchQuery={searchQuery}
            activeAccountId={activeAccountId}
            activeLabel={activeLabel}
            readFilter={readFilter}
            activeCategory={activeCategory}
          />
        ) : isGrouped ? (
          <GroupedThreadList
            scrollElement={scrollElement}
            threads={filteredThreads}
            groupBy={groupBy}
            selectedThreadId={selectedThreadId}
            archiveRemoves={activeLabel === "inbox"}
            canTrash={activeLabel !== "trash"}
            onThreadClick={handleThreadClick}
            onThreadContextMenu={handleThreadContextMenu}
            followUpThreadIds={followUpThreadIds}
            accountEmails={isUnified ? accountEmails : undefined}
          />
        ) : (
          <>
            <InboxStream
              scrollElement={scrollElement}
              ruleBundles={ruleBundles}
              onToggleRuleBundle={toggleRuleBundle}
              threads={visibleThreads}
              categoryMap={bundleInStream ? categoryMap : null}
              canSweep={activeLabel === "inbox"}
              selectedThreadId={selectedThreadId}
              onThreadClick={handleThreadClick}
              onThreadContextMenu={handleThreadContextMenu}
              followUpThreadIds={followUpThreadIds}
              accountEmails={isUnified ? accountEmails : undefined}
              attachmentPreviews={attachmentPreviews}
              seenSplit={newForYou && !pile}
              bundledSenders={searchThreadIds === null && !pile ? bundledSenders : undefined}
            />
            {loadingMore && (
              <div className="px-4 py-3 text-center text-[11px] text-text-tertiary">
                Loading more...
              </div>
            )}
            {!hasMore && threads.length > PAGE_SIZE && (
              <div className="px-4 py-3 text-center text-[11px] text-text-tertiary">
                All conversations loaded
              </div>
            )}
          </>
        )}
      </div>
      <Tooltip content="Compose" shortcut={shortcutLabel("action.compose")} side="left" type="label">
        <UiButton
          onClick={() => openComposer()}
          className="absolute bottom-5 right-5 size-11! rounded-full! border-0! bg-accent! text-white! shadow-[0_4px_14px_rgba(0,0,0,0.18)] transition-colors duration-150 hover:bg-accent-hover!"
        >
          <Pencil className="size-5" aria-hidden="true" />
        </UiButton>
      </Tooltip>
    </div>
  );
}

/** The header's read-filter and group-by menus, drawn as quiet macOS popup buttons. */
const POPUP_BUTTON =
  "h-7! border-0! bg-transparent! px-2! gap-1! text-[12px]! text-text-secondary! hover:bg-bg-hover! hover:text-text-primary! data-open:bg-bg-hover! data-open:text-text-primary! focus-visible:ring-2 focus-visible:ring-accent/40";

function EmptyStateForContext({
  searchQuery,
  activeAccountId,
  activeLabel,
  readFilter,
  activeCategory,
}: {
  searchQuery: string | null;
  activeAccountId: string | null;
  activeLabel: string;
  readFilter: string;
  activeCategory: string;
}) {
  if (searchQuery) {
    return <EmptyState illustration={NoSearchResultsIllustration} title="No results found" subtitle="Try a different search term" />;
  }
  if (readFilter !== "all") {
    return <EmptyState icon={Filter} title={`No ${readFilter} emails`} subtitle="Try changing the filter" />;
  }
  if (!activeAccountId) {
    return <EmptyState illustration={NoAccountIllustration} title="No account connected" subtitle="Add a Gmail account to get started" />;
  }

  switch (activeLabel) {
    case "inbox":
      if (activeCategory !== "All") {
        const categoryMessages: Record<string, { title: string; subtitle: string }> = {
          Primary: { title: "Primary is clear", subtitle: "No important conversations" },
          Updates: { title: "No updates", subtitle: "Notifications and transactional emails appear here" },
          Promotions: { title: "No promotions", subtitle: "Marketing and promotional emails appear here" },
          Social: { title: "No social emails", subtitle: "Social network notifications appear here" },
          Newsletters: { title: "No newsletters", subtitle: "Newsletters and subscriptions appear here" },
        };
        const msg = categoryMessages[activeCategory];
        if (msg) return <EmptyState illustration={InboxClearIllustration} title={msg.title} subtitle={msg.subtitle} />;
      }
      return <EmptyState illustration={InboxClearIllustration} title="You're all caught up" subtitle="No new conversations" />;
    case "reply-later":
      return <EmptyState illustration={InboxClearIllustration} title="Nothing to reply to" subtitle="Put a conversation here with Reply Later, then answer them in one sitting" />;
    case "set-aside":
      return <EmptyState illustration={GenericEmptyIllustration} title="Nothing set aside" subtitle="Set a conversation aside to keep it at hand" />;
    case "starred":
      return <EmptyState illustration={GenericEmptyIllustration} title="No starred conversations" subtitle="Star emails to find them here" />;
    case "snoozed":
      return <EmptyState illustration={GenericEmptyIllustration} title="No snoozed emails" subtitle="Snoozed emails will appear here" />;
    case "sent":
      return <EmptyState illustration={GenericEmptyIllustration} title="No sent messages" />;
    case "drafts":
      return <EmptyState illustration={GenericEmptyIllustration} title="No drafts" />;
    case "trash":
      return <EmptyState illustration={GenericEmptyIllustration} title="Trash is empty" />;
    case "spam":
      return <EmptyState illustration={GenericEmptyIllustration} title="No spam" subtitle="Looking good!" />;
    case "all":
      return <EmptyState illustration={GenericEmptyIllustration} title="No emails yet" />;
    default:
      if (activeLabel.startsWith("smart-folder:")) {
        return <EmptyState icon={FolderSearch} title="No matching emails" subtitle="Try adjusting the smart folder query" />;
      }
      return <EmptyState illustration={GenericEmptyIllustration} title="Nothing here" subtitle="No conversations with this label" />;
  }
}

const RefreshButton = memo(function RefreshButton() {
  const [busy, setBusy] = useState(false);
  const shortcutLabel = useShortcutLabel();
  const refresh = useCallback(() => {
    setBusy(true);
    void refreshMail().finally(() => setBusy(false));
  }, []);
  return (
    <IconButton
      label="Check for new mail"
      shortcut={shortcutLabel("app.syncFolder")}
      icon={<RefreshCw className={busy ? "size-4 animate-spin" : "size-4"} />}
      onClick={refresh}
    />
  );
});

const MarkAllReadButton = memo(function MarkAllReadButton({
  run,
}: {
  run: (onProgress: (done: number, total: number) => void) => Promise<number>;
}) {
  const [status, setStatus] = useState<string | null>(null);
  const busy = status !== null && status.startsWith("Marking");
  const onClick = useCallback(() => {
    setStatus("Marking…");
    let last = 0;
    void run((done, total) => {
      // Repaint at most every 25 threads, and on the last one.
      if (done - last >= 25 || done === total) {
        last = done;
        setStatus(`Marking ${done} / ${total}…`);
      }
    })
      .then((n) => setStatus(n === 0 ? "Nothing unread" : `Marked ${n} read`))
      .catch(() => setStatus("Couldn't mark all read"))
      .finally(() => setTimeout(() => setStatus(null), 2500));
  }, [run]);
  return (
    <>
      {status && <span role="status" className="text-[11px] tabular-nums text-text-tertiary whitespace-nowrap">{status}</span>}
      <IconButton
        label="Mark all as read"
        icon={<MailCheck className="size-4" />}
        onClick={onClick}
        disabled={busy}
      />
    </>
  );
});
