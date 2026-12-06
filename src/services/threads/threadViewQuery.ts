import { infiniteQueryOptions } from "@tanstack/react-query";
import { getThreadsByIds, getThreadsForAccount, getThreadsForCategory } from "@/services/db/threads";
import { getDb } from "@/services/db/connection";
import { getSmartFolderSearchQuery, type SmartFolderRow } from "@/services/search/smartFolderQuery";
import { mapDbThreads, mapThreadRefs } from "@/services/threadMapper";
import { extrasKey, getPileRefs } from "@/services/db/threadExtras";
import { getNeedsYouRefs } from "@/services/db/decisions";
import { queryKeys, type ThreadViewKey } from "@/services/query/keys";
import type { ThreadPage } from "./threadCollections";

export const PAGE_SIZE = 50;
/** Grouping and select-all load the whole folder so group counts are real. */
export const FULL_LIMIT = 50000;
/** Smart folder rows are threads; a folder loads in one go. */
const SMART_FOLDER_PAGE = 5000;
const SMART_FOLDER_ALL = FULL_LIMIT;

/** True when the view pages in as the list scrolls; the others load in one go. */
export function isPagedView(view: ThreadViewKey): boolean {
  return (view.kind === "label" || view.kind === "category") && !view.full;
}

/**
 * One page of a thread list. Only label and category views page; the others
 * (smart folders, piles, search hits, whole-folder loads) come back at once.
 */
export async function loadThreadPage(
  view: ThreadViewKey,
  offset: number,
  searchIds?: ReadonlySet<string>,
): Promise<ThreadPage> {
  switch (view.kind) {
    case "label":
    case "category": {
      // Archiving from a loaded page shifts later rows up. Re-reading the page before this one too
      // (rows already shown drop out as repeats) keeps them from being skipped.
      const overlap = view.full ? 0 : Math.min(offset, PAGE_SIZE);
      const limit = (view.full ? FULL_LIMIT : PAGE_SIZE) + overlap;
      const from = offset - overlap;
      const rows =
        view.kind === "category"
          ? await getThreadsForCategory(view.accountId, view.category, limit, from, view.readFilter, view.unreadFirst)
          : await getThreadsForAccount(view.accountId, view.labelId || undefined, limit, from, view.readFilter, view.unreadFirst);
      return { threads: await mapDbThreads(rows), raw: Math.max(0, rows.length - overlap) };
    }
    case "smartFolder": {
      const { sql, params } = getSmartFolderSearchQuery(
        view.query,
        view.accountId,
        view.full ? SMART_FOLDER_ALL : SMART_FOLDER_PAGE,
      );
      const rows = await (await getDb()).select<SmartFolderRow[]>(sql, params);
      return { threads: await mapThreadRefs(rows), raw: rows.length };
    }
    case "pile": {
      // A pile is a short local list, shown in the order threads were added.
      const refs = view.pile === "needs_you" ? await getNeedsYouRefs(view.accountId) : await getPileRefs(view.pile, view.accountId);
      const order = new Map(refs.map((r, i) => [extrasKey(r.account_id, r.thread_id), i]));
      const rows = (await getThreadsByIds([...new Set(refs.map((r) => r.thread_id))], view.accountId))
        .filter((t) => order.has(extrasKey(t.account_id, t.id)));
      const threads = await mapDbThreads(rows);
      threads.sort((a, b) => order.get(extrasKey(a.accountId, a.id))! - order.get(extrasKey(b.accountId, b.id))!);
      return { threads, raw: rows.length };
    }
    case "search": {
      // Search hits come from the whole mail store, not from the page that happens to be loaded.
      const rows = await getThreadsByIds([...(searchIds ?? [])], view.accountId);
      return { threads: await mapDbThreads(rows), raw: rows.length };
    }
  }
}

/**
 * The query behind a thread list. Paged views ask for the next page while
 * the last one came back full; refetches (after sync) reload every loaded page.
 */
export function threadListQueryOptions(view: ThreadViewKey, searchIds?: ReadonlySet<string>, enabled = true) {
  return infiniteQueryOptions({
    queryKey: queryKeys.threads.list(view),
    queryFn: ({ pageParam }) => loadThreadPage(view, pageParam, searchIds),
    initialPageParam: 0,
    // `undefined` (not false) means no next page.
    getNextPageParam: (last: ThreadPage, pages: ThreadPage[]): number | undefined =>
      isPagedView(view) && last.raw === PAGE_SIZE ? pages.reduce((n, p) => n + p.raw, 0) : undefined,
    enabled,
  });
}
