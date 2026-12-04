import { memo, useCallback, useEffect, useRef, useState } from "react";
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
import { formatRelativeDate } from "@/utils/date";

const PAGE = 20;

/** Newsletters laid out open, newest first, to scroll through like a feed. */
export function FeedPage() {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const loadingRef = useRef(false);

  const load = useCallback(async (offset: number) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const rows = await getThreadsForCategory(null, "Newsletters", PAGE, offset);
      const mapped = await mapDbThreads(rows);
      setThreads((prev) => (offset === 0 ? mapped : [...prev, ...mapped]));
      setHasMore(rows.length === PAGE);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(0);
  }, [load]);

  const remove = useCallback((id: string) => setThreads((prev) => prev.filter((t) => t.id !== id)), []);

  const markAllRead = async () => {
    const unread = threads.filter((t) => !t.isRead);
    setThreads((prev) => prev.map((t) => ({ ...t, isRead: true })));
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
        <div className="mx-auto w-full max-w-3xl px-4 py-4 space-y-4">
          {threads.map((t) => (
            <FeedItem key={`${t.accountId}/${t.id}`} thread={t} onRemoved={remove} />
          ))}
          {hasMore && (
            <div className="flex justify-center py-2">
              <Button variant="secondary" size="sm" onClick={() => load(threads.length)}>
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
    <article ref={ref} className="overflow-hidden rounded-lg border border-border-primary bg-bg-secondary">
      <header className="flex items-center gap-3 px-4 py-2.5 border-b border-border-primary">
        <div className="flex-1 min-w-0">
          <div className={`truncate text-sm ${thread.isRead ? "text-text-secondary" : "font-semibold text-text-primary"}`}>
            {threadTitle(thread)}
          </div>
          <div className="truncate text-xs text-text-tertiary">
            {thread.fromName ?? thread.fromAddress ?? "Unknown"} · {formatRelativeDate(thread.lastMessageAt)}
          </div>
        </div>
        <IconButton label="Open conversation" icon={<ExternalLink className="size-4" />} onClick={() => peekThread(thread.accountId, thread.id)} />
        <IconButton
          label="Archive"
          icon={<Archive className="size-4" />}
          onClick={() => {
            onRemoved(thread.id);
            void archiveThread(thread.accountId, thread.id, []);
          }}
        />
      </header>
      <div className="min-h-32 max-h-[70vh] overflow-y-auto bg-bg-primary">
        {message ? (
          <EmailRenderer
            html={message.body_html}
            text={message.body_text ?? message.snippet}
            senderAddress={message.from_address}
            accountId={thread.accountId}
            messageId={message.id}
          />
        ) : (
          <div className="px-4 py-6 text-sm text-text-tertiary">{thread.snippet}</div>
        )}
      </div>
    </article>
  );
});
