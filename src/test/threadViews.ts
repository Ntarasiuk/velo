import type { QueryClient } from "@tanstack/react-query";
import type { Thread } from "@/stores/threadStore";
import { queryKeys, type ThreadViewKey } from "@/services/query/keys";
import { acquireThreadView, threadKey, type ThreadListData, type ViewThread } from "@/services/threads/threadCollections";
import { createTestQueryClient } from "./queryClient";

export const INBOX_VIEW: ThreadViewKey = {
  kind: "label",
  accountId: "acct-1",
  labelId: "INBOX",
  readFilter: "all",
  unreadFirst: false,
  full: false,
};

export function makeThread(id: string, overrides: Partial<Thread> = {}): Thread {
  return {
    id,
    accountId: "acct-1",
    subject: `Subject ${id}`,
    snippet: null,
    lastMessageAt: 1000,
    messageCount: 1,
    isRead: false,
    isStarred: false,
    isPinned: false,
    isMuted: false,
    hasAttachments: false,
    labelIds: ["INBOX"],
    fromName: null,
    fromAddress: null,
    ...overrides,
  };
}

/**
 * Put `threads` in the query cache as one list's result and open that list's
 * collection, as EmailList does. Read rows back through `rows()` (the live
 * query, in list order) or `row(id)`.
 */
export function seedThreadList(threads: Thread[], view: ThreadViewKey = INBOX_VIEW, client: QueryClient = createTestQueryClient()) {
  const key = queryKeys.threads.list(view);
  const data: ThreadListData = { pages: [{ threads, raw: threads.length }], pageParams: [0] };
  client.setQueryData(key, data);
  const entry = acquireThreadView(client, key, view);
  return {
    client,
    key,
    entry,
    rows: () => entry.live.toArray as ViewThread[],
    row: (id: string, accountId = "acct-1") => entry.collection.get(threadKey(accountId, id)),
  };
}
