import type { Thread } from "@/stores/threadStore";

export type GroupBy = "none" | "sender" | "subject" | "time";

export interface ThreadGroup {
  key: string;
  title: string;
  subtitle: string | null;
  /** Address used for the avatar, sender groups only. */
  email: string | null;
  threads: Thread[];
  unreadCount: number;
}

const DAY = 86_400_000;

/** Strip reply/forward prefixes so a conversation's variants land together. */
export function normalizeSubject(subject: string | null): string {
  let s = (subject ?? "").trim();
  for (;;) {
    const next = s.replace(/^(re|fwd?|aw|wg|tr)(\[\d+\])?\s*:\s*/i, "");
    if (next === s) break;
    s = next;
  }
  return s.replace(/\s+/g, " ").trim();
}

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Bucket for a timestamp: recent days and weeks by name, then by month. */
export function timeBucket(timestamp: number, now: number): { key: string; title: string; order: number } {
  const today = startOfDay(now);
  if (timestamp >= today) return { key: "today", title: "Today", order: today };
  if (timestamp >= today - DAY) return { key: "yesterday", title: "Yesterday", order: today - DAY };
  if (timestamp >= today - 7 * DAY) return { key: "week", title: "Last 7 days", order: today - 7 * DAY };
  if (timestamp >= today - 30 * DAY) return { key: "month", title: "Last 30 days", order: today - 30 * DAY };
  const d = new Date(timestamp);
  const monthStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  return {
    key: `m-${d.getFullYear()}-${d.getMonth()}`,
    title: d.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
    order: monthStart,
  };
}

/**
 * Group threads for bulk cleanup. Sender and subject groups are ordered
 * biggest first (the best cleanup targets); time groups newest first.
 * Threads keep their incoming order inside each group.
 */
export function groupThreads(threads: Thread[], groupBy: GroupBy, now = Date.now()): ThreadGroup[] {
  if (groupBy === "none") return [];
  const groups = new Map<string, ThreadGroup & { order: number }>();

  for (const thread of threads) {
    let key: string;
    let title: string;
    let subtitle: string | null = null;
    let email: string | null = null;
    let order = 0;

    if (groupBy === "sender") {
      email = thread.fromAddress?.toLowerCase() ?? null;
      key = email ?? "unknown";
      title = thread.fromName ?? thread.fromAddress ?? "Unknown sender";
      subtitle = thread.fromName ? thread.fromAddress : null;
    } else if (groupBy === "subject") {
      const subject = normalizeSubject(thread.subject);
      key = subject.toLowerCase() || "(no subject)";
      title = subject || "(No subject)";
    } else {
      ({ key, title, order } = timeBucket(thread.lastMessageAt, now));
    }

    let group = groups.get(key);
    if (!group) {
      group = { key, title, subtitle, email, threads: [], unreadCount: 0, order };
      groups.set(key, group);
    }
    group.threads.push(thread);
    if (!thread.isRead) group.unreadCount++;
  }

  const list = [...groups.values()];
  if (groupBy === "time") list.sort((a, b) => b.order - a.order);
  else list.sort((a, b) => b.threads.length - a.threads.length || a.title.localeCompare(b.title));
  return list;
}
