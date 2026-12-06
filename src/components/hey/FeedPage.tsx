import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { Newspaper, Archive, ExternalLink, CheckCheck } from "lucide-react";
import { PageShell } from "./PageShell";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { EmptyState } from "../ui/EmptyState";
import { EmailRenderer } from "../email/EmailRenderer";
import { getThreadsForCategory } from "@/services/db/threads";
import { getMessagesForThread, type DbMessage } from "@/services/db/messages";
import { mapDbThreads } from "@/services/threadMapper";
import { runBulkThreadAction } from "@/services/bulkThreadActions";
import { archiveThread } from "@/services/emailActions";
import { peekThread } from "@/stores/threadPeekStore";
import type { Thread } from "@/stores/threadStore";
import { threadTitle } from "@/utils/threadTitle";
import { queryKeys } from "@/services/query/keys";
import { formatRelativeDate } from "@/utils/date";

const PAGE = 20;

interface FeedPageData {
  threads: Thread[];
  raw: number;
}

async function loadFeedPage(offset: number): Promise<FeedPageData> {
  const rows = await getThreadsForCategory(null, "Newsletters", PAGE, offset);
  return { threads: await mapDbThreads(rows), raw: rows.length };
}

/** Newsletters laid out open, newest first, to scroll through like a feed. */
export function FeedPage() {
  const queryClient = useQueryClient();
  const feed = useInfiniteQuery({
    queryKey: queryKeys.hey.feed(),
    queryFn: ({ pageParam }) => loadFeedPage(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.raw === PAGE ? pages.reduce((n, p) => n + p.raw, 0) : undefined),
  });
  const threads = useMemo(() => feed.data?.pages.flatMap((p) => p.threads) ?? [], [feed.data]);
  const loading = feed.isPending;
  const hasMore = feed.hasNextPage;

  // Rows the page changed itself: shown at once, kept until the next refetch.
  const patchThreads = useCallback(
    (change: (threads: Thread[]) => Thread[]) =>
      queryClient.setQueryData<InfiniteData<FeedPageData, number>>(queryKeys.hey.feed(), (data) =>
        data ? { ...data, pages: data.pages.map((p) => ({ ...p, threads: change(p.threads) })) } : data,
      ),
    [queryClient],
  );
  const remove = useCallback((id: string) => patchThreads((list) => list.filter((t) => t.id !== id)), [patchThreads]);

  const markAllRead = async () => {
    const unread = threads.filter((t) => !t.isRead);
    patchThreads((list) => list.map((t) => (t.isRead ? t : { ...t, isRead: true })));
    await runBulkThreadAction(unread, "markRead", false);
  };

  const unreadCount = threads.filter((t) => !t.isRead).length;

  return (
    <PageShell
      icon={Newspaper}
      title="The Feed"
      count={threads.length}
      actions={
        unreadCount > 0 ? (
          <Button variant="secondary" size="sm" icon={<CheckCheck className="size-3.5" />} onClick={markAllRead}>
            Mark {unreadCount} read
          </Button>
        ) : undefined
      }
    >
      {loading ? null : threads.length === 0 ? (
        <EmptyState
          icon={Newspaper}
          title="Nothing in The Feed"
          subtitle="Newsletters land here. Send a sender here from the Screener or the contact sidebar."
        />
      ) : (
        <div className="mx-auto w-full max-w-3xl px-6 pb-6 divide-y divide-border-secondary">
          {threads.map((t) => (
            <FeedItem key={`${t.accountId}/${t.id}`} thread={t} onRemoved={remove} />
          ))}
          {hasMore && (
            <div className="flex justify-center py-4">
              <Button variant="secondary" size="sm" disabled={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>
                Load more
              </Button>
            </div>
          )}
        </div>
      )}
    </PageShell>
  );
}

const FeedItem = memo(function FeedItem({ thread, onRemoved }: { thread: Thread; onRemoved: (id: string) => void }) {
  const ref = useRef<HTMLElement | null>(null);
  const [message, setMessage] = useState<DbMessage | null>(null);
  const [near, setNear] = useState(false);

  // Bodies are heavy: load each one only as it comes near the viewport.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: "600px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    getMessagesForThread(thread.accountId, thread.id)
      .then((messages) => {
        if (!cancelled) setMessage(messages[messages.length - 1] ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [near, thread.accountId, thread.id]);

  return (
    <article ref={ref} className="group/feed py-5">
      <header className="flex items-center gap-3 pb-3">
        <div className="flex-1 min-w-0">
          <div className={`truncate text-[15px] tracking-[-0.01em] text-text-primary ${thread.isRead ? "font-medium" : "font-semibold"}`}>
            {threadTitle(thread)}
          </div>
          <div className="mt-0.5 truncate text-[12px] text-text-tertiary">
            {thread.fromName ?? thread.fromAddress ?? "Unknown"} · {formatRelativeDate(thread.lastMessageAt)}
          </div>
        </div>
        <IconButton className="opacity-0 transition-opacity duration-150 group-hover/feed:opacity-100 focus-visible:opacity-100" label="Open conversation" icon={<ExternalLink className="size-4" />} onClick={() => peekThread(thread.accountId, thread.id)} />
        <IconButton
          className="opacity-0 transition-opacity duration-150 group-hover/feed:opacity-100 focus-visible:opacity-100"
          label="Archive"
          icon={<Archive className="size-4" />}
          onClick={() => {
            onRemoved(thread.id);
            void archiveThread(thread.accountId, thread.id, []);
          }}
        />
      </header>
      <div className="min-h-32 max-h-[70vh] overflow-y-auto">
        {message ? (
          <EmailRenderer
            html={message.body_html}
            text={message.body_text ?? message.snippet}
            senderAddress={message.from_address}
            accountId={thread.accountId}
            messageId={message.id}
          />
        ) : (
          <div className="py-4 text-[13px] text-text-secondary">{thread.snippet}</div>
        )}
      </div>
    </article>
  );
});
