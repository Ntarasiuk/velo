import { useLayoutEffect } from "react";
import { hashKey, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useThreadStore } from "@/stores/threadStore";
import type { ThreadViewKey } from "@/services/query/keys";
import { acquireThreadView, releaseThreadView } from "@/services/threads/threadCollections";
import { threadListQueryOptions } from "@/services/threads/threadViewQuery";

const NO_VIEW: ThreadViewKey = { kind: "label", accountId: null, labelId: "", readFilter: "all", unreadFirst: false, full: false };

/**
 * Load a thread list through TanStack Query and show it through its TanStack
 * DB collection. The live query's rows (optimistic changes included) are
 * mirrored into `useThreadStore().threads`, which the reading pane, keyboard
 * navigation and bulk actions read. `view` null clears the list.
 */
export function useThreadList(view: ThreadViewKey | null, searchIds?: ReadonlySet<string>) {
  const client = useQueryClient();
  const options = threadListQueryOptions(view ?? NO_VIEW, searchIds, view !== null);
  const query = useInfiniteQuery(options);
  const hash = view ? hashKey(options.queryKey) : null;

  useLayoutEffect(() => {
    const store = useThreadStore.getState();
    if (!view) {
      store.setThreads([]);
      return;
    }
    const entry = acquireThreadView(client, options.queryKey, view);
    // Until the new list's first result arrives the previous rows stay up, as they always have.
    const push = () => {
      if (entry.lastData !== undefined) useThreadStore.getState().setThreads(entry.live.toArray);
    };
    // Called in the same tick as each change, so the store never lags the collection.
    const sub = entry.live.subscribeChanges(push);
    entry.onData.add(push);
    push();
    return () => {
      sub.unsubscribe();
      entry.onData.delete(push);
      releaseThreadView(entry);
    };
    // The hash is the view's identity; `view` and `options` are rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, hash]);

  return query;
}
