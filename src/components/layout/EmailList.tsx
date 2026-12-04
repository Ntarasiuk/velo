import { ListThread } from "../email/ListThread";
import { useEffect, useCallback, useMemo, useRef, useState, memo } from "react";
import { CSSTransition } from "react-transition-group";
import { GroupedThreadList } from "../email/GroupedThreadList";
import { InboxStream } from "../email/InboxStream";
import { getAttachmentPreviews, type ThreadPreviews } from "@/services/attachments/previews";
import { runBulkThreadAction, type BulkAction } from "@/services/bulkThreadActions";
import { Checkbox } from "../ui/Checkbox";
import { CategoryTabs } from "../email/CategoryTabs";
import { SearchBar } from "../search/SearchBar";
import { EmailListSkeleton } from "../ui/Skeleton";
import { useThreadStore, focusThreadAccount, type Thread } from "@/stores/threadStore";
import { useAccountStore } from "@/stores/accountStore";
import { useUIStore } from "@/stores/uiStore";
import { useActiveLabel, useSelectedThreadId, useActiveCategory } from "@/hooks/useRouteNavigation";
import { navigateToThread, navigateToLabel } from "@/router/navigate";
import { getThreadsForAccount, getThreadsForCategory, getThreadsByIds } from "@/services/db/threads";
import { getCategoriesForThreads, getCategoryUnreadCounts } from "@/services/db/threadCategories";
import { getActiveFollowUpThreadIds } from "@/services/db/followUpReminders";
import { getBundleRules, getHeldThreadIds, getBundleSummaries, type DbBundleRule } from "@/services/db/bundleRules";
import { getGmailClient } from "@/services/gmail/tokenManager";
import { useLabelStore } from "@/stores/labelStore";
import { useSmartFolderStore } from "@/stores/smartFolderStore";
import { useContextMenuStore } from "@/stores/contextMenuStore";
import { useComposerStore } from "@/stores/composerStore";
import { getMessagesForThread } from "@/services/db/messages";
import { getSmartFolderSearchQuery, getSmartFolderUnreadQuery, type SmartFolderRow } from "@/services/search/smartFolderQuery";
import { getDb } from "@/services/db/connection";
import { mapDbThreads, mapThreadRefs } from "@/services/threadMapper";
import { extrasKey, getPileRefs, type Pile } from "@/services/db/threadExtras";
import { getBundledSenders } from "@/services/db/senderRules";
import { EXTRAS_CHANGED, mergeThreads } from "@/services/threadExtrasActions";
import { GitMerge, RefreshCw, MailCheck } from "lucide-react";
import { refreshMail } from "@/services/gmail/syncManager";
import { navigateToLabel as goTo } from "@/router/navigate";
import { Archive, Trash2, X, Ban, Filter, ChevronRight, Package, FolderSearch, Pencil, Mail, MailOpen } from "lucide-react";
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

const PAGE_SIZE = 50;

const READ_FILTER_OPTIONS: SelectOption<"all" | "unread" | "read">[] = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "read", label: "Read" },
];

type GroupChoice = "none" | "seen" | "sender" | "subject" | "time";
const GROUP_BY_OPTIONS: SelectOption<GroupChoice>[] = [
  { value: "none", label: "No grouping" },
  { value: "seen", label: "New for you" },
  { value: "sender", label: "By sender" },
  { value: "subject", label: "By subject" },
  { value: "time", label: "By time" },
];
// Grouping needs the whole folder, not a page, to count each group.
// Grouping and select-all load the whole folder so group counts are real.
const GROUP_LIMIT = 50000;
const SMART_FOLDER_PAGE = 1000;
const SMART_FOLDER_ALL = 100000;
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
};

const PILES: Record<string, Pile> = { "reply-later": "reply_later", "set-aside": "set_aside" };
const VIEW_TITLES: Record<string, string> = { "reply-later": "Reply Later", "set-aside": "Set Aside", all: "All Mail" };

export function EmailList({ width, listRef }: { width?: number; listRef?: React.Ref<HTMLDivElement> }) {
  const threads = useThreadStore((s) => s.threads);
  const selectedThreadId = useSelectedThreadId();
  const selectedThreadIds = useThreadStore((s) => s.selectedThreadIds);
  const shortcutLabel = useShortcutLabel();
  const isLoading = useThreadStore((s) => s.isLoading);
  const setThreads = useThreadStore((s) => s.setThreads);
  const setLoading = useThreadStore((s) => s.setLoading);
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
  const [bundledSenders, setBundledSenders] = useState<Set<string>>(() => new Set());
  const readingPanePosition = useUIStore((s) => s.readingPanePosition);
  const userLabels = useLabelStore((s) => s.labels);

  const inboxViewMode = useUIStore((s) => s.inboxViewMode);
  const routerCategory = useActiveCategory();

  // In split mode, use the router's category; in unified mode, always use "All"
  const activeCategory = inboxViewMode === "split" ? routerCategory : "All";
  const setActiveCategory = inboxViewMode === "split"
    ? (cat: string) => navigateToLabel("inbox", { category: cat })
    : () => {};

  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [categoryMap, setCategoryMap] = useState<Map<string, string>>(() => new Map());
  const [categoryUnreadCounts, setCategoryUnreadCounts] = useState<Map<string, number>>(() => new Map());
  const [followUpThreadIds, setFollowUpThreadIds] = useState<Set<string>>(() => new Set());
  const [attachmentPreviews, setAttachmentPreviews] = useState<Map<string, ThreadPreviews>>(() => new Map());
  const [bundleRules, setBundleRules] = useState<DbBundleRule[]>([]);
  const [heldThreadIds, setHeldThreadIds] = useState<Set<string>>(() => new Set());
  const [expandedBundles, setExpandedBundles] = useState<Set<string>>(() => new Set());
  const [bundleSummaries, setBundleSummaries] = useState<Map<string, { count: number; latestSubject: string | null; latestSender: string | null }>>(() => new Map());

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
    const keys = new Set(unique.keys());
    const store = useThreadStore.getState();
    store.setThreads(store.threads.map((t) => (!t.isRead && keys.has(`${t.accountId}:${t.id}`) ? { ...t, isRead: true } : t)));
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

  const searchThreadIds = useThreadStore((s) => s.searchThreadIds);
  const searchQuery = useThreadStore((s) => s.searchQuery);

  const filteredThreads = useMemo(() => {
    let filtered = threads;
    // Apply search filter
    if (searchThreadIds !== null) {
      filtered = filtered.filter((t) => searchThreadIds.has(t.id));
    }
    // Apply read filter
    if (readFilter === "unread") filtered = filtered.filter((t) => !t.isRead);
    else if (readFilter === "read") filtered = filtered.filter((t) => t.isRead);
    // Category filtering is now server-side (Phase 4) — no client-side filter needed
    return filtered;
  }, [threads, readFilter, searchThreadIds]);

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

  const clearSearch = useThreadStore((s) => s.clearSearch);
  const bundleInStream = activeLabel === "inbox" && activeCategory === "All" && searchThreadIds === null;
  const isGrouped = groupBy !== "none";
  // Select-all needs every conversation in the folder loaded, the same as grouping does.
  const [loadAll, setLoadAll] = useState(false);
  const selectAfterLoad = useRef(false);
  const pageSize = isGrouped || loadAll ? GROUP_LIMIT : PAGE_SIZE;

  const loadThreads = useCallback(async () => {
    if (!hasAccount) {
      setThreads([]);
      return;
    }

    // A search owns the list until it is cleared; a background sync must not replace its results.
    if (useThreadStore.getState().searchThreadIds !== null) return;
    setLoading(true);
    setHasMore(true);
    try {
      // Smart folder query path
      if (isSmartFolder && activeSmartFolder) {
        // Rows are messages, so the limit is set well above the thread count shown.
        const { sql, params } = getSmartFolderSearchQuery(
          activeSmartFolder.query,
          listAccountId,
          pageSize === GROUP_LIMIT ? SMART_FOLDER_ALL : SMART_FOLDER_PAGE,
        );
        const db = await getDb();
        const rows = await db.select<SmartFolderRow[]>(sql, params);
        const mapped = await mapThreadRefs(rows);
        setThreads(mapped);
        setHasMore(false); // Smart folders load all at once
      } else if (pile) {
        // A pile is a short local list, shown in the order threads were added.
        const refs = await getPileRefs(pile, listAccountId);
        const order = new Map(refs.map((r, i) => [extrasKey(r.account_id, r.thread_id), i]));
        const rows = (await getThreadsByIds([...new Set(refs.map((r) => r.thread_id))], listAccountId))
          .filter((t) => order.has(extrasKey(t.account_id, t.id)));
        const mapped = await mapDbThreads(rows);
        mapped.sort((a, b) => order.get(extrasKey(a.accountId, a.id))! - order.get(extrasKey(b.accountId, b.id))!);
        setThreads(mapped);
        setHasMore(false);
      } else {
        let dbThreads;
        // Server-side category filtering for inbox
        if (activeLabel === "inbox" && activeCategory !== "All") {
          dbThreads = await getThreadsForCategory(listAccountId, activeCategory, pageSize, 0, readFilter, newForYou);
        } else {
          const gmailLabelId = LABEL_MAP[activeLabel] ?? activeLabel;
          dbThreads = await getThreadsForAccount(
            listAccountId,
            gmailLabelId || undefined,
            pageSize,
            0,
            readFilter,
            newForYou,
          );
        }

        const mapped = await mapDbThreads(dbThreads);
        setThreads(mapped);
        setHasMore(pageSize === PAGE_SIZE && dbThreads.length === PAGE_SIZE);
        if (selectAfterLoad.current) {
          selectAfterLoad.current = false;
          useThreadStore.getState().selectAll();
        }
      }
    } catch (err) {
      console.error("Failed to load threads:", err);
    } finally {
      setLoading(false);
    }
  }, [hasAccount, listAccountId, activeLabel, activeCategory, readFilter, isSmartFolder, activeSmartFolder, isGrouped, pageSize, pile, newForYou, setThreads, setLoading]);

  const loadMore = useCallback(async () => {
    if (!hasAccount || loadingMore || !hasMore) return;

    setLoadingMore(true);
    try {
      const offset = threads.length;
      let dbThreads;
      if (activeLabel === "inbox" && activeCategory !== "All") {
        dbThreads = await getThreadsForCategory(listAccountId, activeCategory, PAGE_SIZE, offset, readFilter, newForYou);
      } else {
        const gmailLabelId = LABEL_MAP[activeLabel] ?? activeLabel;
        dbThreads = await getThreadsForAccount(
          listAccountId,
          gmailLabelId || undefined,
          PAGE_SIZE,
          offset,
          readFilter,
          newForYou,
        );
      }

      const mapped = await mapDbThreads(dbThreads);
      if (mapped.length > 0) {
        setThreads([...threads, ...mapped]);
      }
      setHasMore(dbThreads.length === PAGE_SIZE);
    } catch (err) {
      console.error("Failed to load more threads:", err);
    } finally {
      setLoadingMore(false);
    }
  }, [hasAccount, listAccountId, activeLabel, activeCategory, readFilter, newForYou, threads, loadingMore, hasMore, setThreads]);

  // Leaving the folder, account or category ends the search. Declared before the load effect so it runs first.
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

  useEffect(() => {
    loadThreads();
  }, [loadThreads]);

  // Search results come from the whole mail store, not from the page that happens to be loaded.
  const wasSearching = useRef(false);
  useEffect(() => {
    if (searchThreadIds === null) {
      if (wasSearching.current) {
        wasSearching.current = false;
        loadThreads();
      }
      return;
    }
    wasSearching.current = true;
    let cancelled = false;
    (async () => {
      const rows = await getThreadsByIds([...searchThreadIds], listAccountId);
      if (cancelled) return;
      setThreads(await mapDbThreads(rows));
      setHasMore(false);
    })().catch((err) => console.error("Failed to load search results:", err));
    return () => {
      cancelled = true;
    };
    // loadThreads changes identity with the view; only the search itself should re-run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchThreadIds]);

  // Stable thread ID key — only changes when the actual set of thread IDs changes, not on every array reference
  const threadIdKey = useMemo(() => threads.map((t) => t.id).join(","), [threads]);

  // Load all thread metadata (categories, unread counts, follow-ups, bundles) in one coordinated effect
  useEffect(() => {
    let cancelled = false;

    if (!hasAccount) {
      setCategoryMap(new Map());
      setCategoryUnreadCounts(new Map());
      setFollowUpThreadIds(new Set());
      setBundleRules([]);
      setHeldThreadIds(new Set());
      setBundleSummaries(new Map());
      return;
    }

    const threadIds = threadIdKey ? threadIdKey.split(",") : [];
    const isInbox = activeLabel === "inbox";
    const isAllCategory = activeCategory === "All";

    const loadMetadata = async () => {
      try {
        // Build all promises based on current view
        const promises: Promise<void>[] = [];

        // Categories (only for inbox "All" tab with threads)
        if (isInbox && isAllCategory && threadIds.length > 0) {
          promises.push(
            getCategoriesForThreads(listAccountId, threadIds).then((result) => {
              if (!cancelled) setCategoryMap(result);
            }),
          );
        } else {
          setCategoryMap(new Map());
        }

        // Unread counts (only for inbox)
        if (isInbox) {
          promises.push(
            getCategoryUnreadCounts(listAccountId).then((result) => {
              if (!cancelled) setCategoryUnreadCounts(result);
            }),
          );
        } else {
          setCategoryUnreadCounts(new Map());
        }

        // Attachment previews, only for threads that have attachments
        const withAttachments = useThreadStore.getState().threads.filter((t) => t.hasAttachments).map((t) => t.id);
        promises.push(
          getAttachmentPreviews(withAttachments).then((result) => {
            if (!cancelled) setAttachmentPreviews(result);
          }).catch(() => {}),
        );

        // Follow-up indicators
        if (threadIds.length > 0) {
          promises.push(
            getActiveFollowUpThreadIds(listAccountId, threadIds).then((result) => {
              if (!cancelled) setFollowUpThreadIds(result);
            }).catch(() => {
              if (!cancelled) setFollowUpThreadIds(new Set());
            }),
          );
        } else {
          setFollowUpThreadIds(new Set());
        }

        // Bundle rules + held threads (only for a single account's inbox)
        if (isInbox && listAccountId) {
          promises.push(
            getBundleRules(listAccountId).then(async (rules) => {
              if (cancelled) return;
              const bundled = rules.filter((r) => r.is_bundled);
              setBundleRules(bundled);
              // Batch-fetch all summaries in 2 queries instead of 2N
              if (bundled.length > 0) {
                const summaries = await getBundleSummaries(listAccountId, bundled.map((r) => r.category)).catch(() => new Map());
                if (!cancelled) setBundleSummaries(summaries);
              } else {
                if (!cancelled) setBundleSummaries(new Map());
              }
            }).catch(() => {
              if (!cancelled) setBundleRules([]);
            }),
          );
          promises.push(
            getHeldThreadIds(listAccountId).then((result) => {
              if (!cancelled) setHeldThreadIds(result);
            }).catch(() => {
              if (!cancelled) setHeldThreadIds(new Set());
            }),
          );
        } else {
          setBundleRules([]);
          setHeldThreadIds(new Set());
          setBundleSummaries(new Map());
        }

        await Promise.all(promises);
      } catch (err) {
        console.error("Failed to load thread metadata:", err);
      }
    };

    loadMetadata();
    return () => { cancelled = true; };
  }, [threadIdKey, activeLabel, activeCategory, hasAccount, listAccountId]);

  // Per-sender bundles, and pile views follow changes made elsewhere (context menu, thread view).
  useEffect(() => {
    const refresh = () => {
      getBundledSenders().then(setBundledSenders).catch(() => {});
      if (pile) void loadThreads();
    };
    getBundledSenders().then(setBundledSenders).catch(() => {});
    window.addEventListener(EXTRAS_CHANGED, refresh);
    return () => window.removeEventListener(EXTRAS_CHANGED, refresh);
  }, [pile, loadThreads]);

  // Auto-scroll selected thread into view (triggered by keyboard navigation)
  useEffect(() => {
    if (!selectedThreadId || !scrollContainerRef.current) return;
    const el = scrollContainerRef.current.querySelector(`[data-thread-id="${CSS.escape(selectedThreadId)}"]`);
    if (el) {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [selectedThreadId]);

  // Listen for sync completion to reload (debounced to avoid waterfall from multiple emitters)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handler = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadThreads(), 500);
    };
    window.addEventListener("velo-sync-done", handler);
    return () => {
      window.removeEventListener("velo-sync-done", handler);
      if (timer) clearTimeout(timer);
    };
  }, [loadThreads]);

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
      className={`relative @container flex flex-col bg-bg-app ${
        readingPanePosition === "right"
          ? "min-w-[240px] shrink-0"
          : readingPanePosition === "bottom"
            ? "w-full border-b border-border-primary h-[40%] min-h-[200px]"
            : "w-full flex-1"
      }`}
      style={readingPanePosition === "right" && width ? { width } : undefined}
    >
      {/* Header: title, search, filters */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 shrink-0 border-b border-border-primary bg-bg-primary">
        <Checkbox
          aria-label="Select all conversations"
          checked={multiSelectCount > 0 && multiSelectCount >= filteredThreads.length}
          indeterminate={multiSelectCount > 0 && multiSelectCount < filteredThreads.length}
          onCheckedChange={(checked) => (checked ? selectEverything() : clearMultiSelect())}
        />
        <div className="min-w-0 flex-1 @3xl:flex-none @3xl:w-44">
          <h2 className="text-base font-semibold text-text-primary capitalize flex items-center gap-1.5 truncate">
            {isSmartFolder && <FolderSearch size={14} className="text-accent shrink-0" />}
            {isSmartFolder
              ? activeSmartFolder?.name ?? "Smart Folder"
              : activeLabel === "inbox" && inboxViewMode === "split" && activeCategory !== "All"
                ? `Inbox — ${activeCategory}`
                : LABEL_MAP[activeLabel] !== undefined
                  ? VIEW_TITLES[activeLabel] ?? activeLabel
                  : userLabels.find((l) => l.id === activeLabel)?.name ?? activeLabel}
          </h2>
          <span className="block text-xs text-text-tertiary truncate">
            {isUnified ? "All accounts · " : ""}{filteredThreads.length} conversation{filteredThreads.length !== 1 ? "s" : ""}
          </span>
        </div>
        <div className="order-last basis-full min-w-0 @3xl:order-none @3xl:basis-0 @3xl:flex-1 @3xl:mx-auto @3xl:max-w-xl">
          <SearchBar />
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
        <RefreshButton />
        {activeLabel !== "drafts" && activeLabel !== "sent" && <MarkAllReadButton run={markAllRead} />}
        <Select
          aria-label="Filter by read status"
          options={READ_FILTER_OPTIONS}
          value={readFilter}
          onValueChange={setReadFilter}
        />
        <Select
          aria-label="Group conversations"
          options={GROUP_BY_OPTIONS}
          value={newForYou && groupBy === "none" ? "seen" : groupBy}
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
            className="h-7 px-2.5 text-xs border-0 bg-accent text-white hover:bg-accent-hover"
          >
            Focus & Reply
          </UiButton>
        )}
        </div>
      </div>

      {/* Category tabs (inbox + split mode only) */}
      {activeLabel === "inbox" && inboxViewMode === "split" && (
        <CategoryTabs
          activeCategory={activeCategory}
          onCategoryChange={setActiveCategory}
          unreadCounts={Object.fromEntries(categoryUnreadCounts)}
        />
      )}

      {/* Multi-select action bar */}
      <CSSTransition nodeRef={multiSelectBarRef} in={multiSelectCount > 0} timeout={150} classNames="slide-down" unmountOnExit>
        <div ref={multiSelectBarRef} className="px-3 h-10 shrink-0 border-b border-border-primary bg-bg-tertiary flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-medium text-text-primary whitespace-nowrap">
              {multiSelectCount} selected
            </span>
            {(hasMore || multiSelectCount < filteredThreads.length) && (
              <UiButton
                onClick={selectEverything}
                className="h-auto p-0 border-0 bg-transparent text-xs font-normal text-accent hover:text-accent-hover transition-colors truncate"
              >
                {hasMore ? "Select all in this folder" : `Select all ${filteredThreads.length}`}
              </UiButton>
            )}
            {bulkStatus && <span role="status" className="text-xs text-text-secondary truncate">{bulkStatus}</span>}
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
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto">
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
            {/* Bundle rows for "All" inbox view */}
            {activeLabel === "inbox" && activeCategory === "All" && bundleRules.map((rule) => {
              const summary = bundleSummaries.get(rule.category);
              if (!summary || summary.count === 0) return null;
              const isExpanded = expandedBundles.has(rule.category);
              const bundledThreads = isExpanded
                ? filteredThreads.filter((t) => categoryMap.get(t.id) === rule.category)
                : [];
              return (
                <div key={`bundle-${rule.category}`}>
                  <button
                    onClick={() => {
                      setExpandedBundles((prev) => {
                        const next = new Set(prev);
                        if (next.has(rule.category)) next.delete(rule.category);
                        else next.add(rule.category);
                        return next;
                      });
                    }}
                    className="w-full text-left px-4 py-3 border-b border-border-secondary hover:bg-bg-hover transition-colors flex items-center gap-3"
                  >
                    <div className="w-9 h-9 rounded-full bg-accent/15 flex items-center justify-center shrink-0">
                      <Package size={16} className="text-accent" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-text-primary">
                          {rule.category}
                        </span>
                        <span className="text-xs bg-accent/15 text-accent px-1.5 rounded-full">
                          {summary.count}
                        </span>
                      </div>
                      <span className="text-xs text-text-tertiary truncate block mt-0.5">
                        {summary.latestSender && `${summary.latestSender}: `}{summary.latestSubject ?? ""}
                      </span>
                    </div>
                    <ChevronRight
                      size={14}
                      className={`text-text-tertiary transition-transform shrink-0 ${isExpanded ? "rotate-90" : ""}`}
                    />
                  </button>
                  {isExpanded && bundledThreads.map((thread) => (
                    <div key={thread.id} className="pl-4">
                      <ListThread
                        thread={thread}
                        isSelected={thread.id === selectedThreadId}
                        onClick={handleThreadClick}
                        onContextMenu={handleThreadContextMenu}
                        category={rule.category}
                        hasFollowUp={followUpThreadIds.has(thread.id)}
                      />
                    </div>
                  ))}
                </div>
              );
            })}
            <InboxStream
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
              <div className="px-4 py-3 text-center text-xs text-text-tertiary">
                Loading more...
              </div>
            )}
            {!hasMore && threads.length > PAGE_SIZE && (
              <div className="px-4 py-3 text-center text-xs text-text-tertiary">
                All conversations loaded
              </div>
            )}
          </>
        )}
      </div>
      <Tooltip content="Compose" shortcut={shortcutLabel("action.compose")} side="left" type="label">
        <UiButton
          onClick={() => openComposer()}
          className="absolute bottom-5 right-5 size-12! rounded-full! border-0! bg-accent! text-white! shadow-lg hover:bg-accent-hover!"
        >
          <Pencil className="size-5" aria-hidden="true" />
        </UiButton>
      </Tooltip>
    </div>
  );
}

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
      {status && <span role="status" className="text-xs text-text-tertiary whitespace-nowrap">{status}</span>}
      <IconButton
        label="Mark all as read"
        icon={<MailCheck className="size-4" />}
        onClick={onClick}
        disabled={busy}
      />
    </>
  );
});
