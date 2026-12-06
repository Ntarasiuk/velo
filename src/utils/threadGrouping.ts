import type { Thread } from "@/stores/threadStore";
import { registrableDomain } from "./emailUtils";

export type GroupBy = "none" | "sender" | "domain" | "subject" | "time";

export interface ThreadGroup {
  key: string;
  title: string;
  subtitle: string | null;
  /** Address used for the avatar (sender and domain groups). */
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
  const sendersOf = new Map<string, Map<string, number>>();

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
    } else if (groupBy === "domain") {
      const address = thread.fromAddress?.toLowerCase() ?? null;
      const domain = address ? registrableDomain(address) : null;
      key = domain ?? "unknown";
      title = domain ?? "Unknown domain";
      if (address) {
        let senders = sendersOf.get(key);
        if (!senders) sendersOf.set(key, (senders = new Map()));
        senders.set(address, (senders.get(address) ?? 0) + 1);
      }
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

  // A domain group shows how many senders it holds and uses its busiest sender's avatar.
  for (const [key, senders] of sendersOf) {
    const group = groups.get(key)!;
    let top: string | null = null;
    let most = 0;
    for (const [address, n] of senders) if (n > most) [top, most] = [address, n];
    group.email = top;
    group.subtitle = senders.size === 1 ? top : `${senders.size} senders`;
  }

  const list = [...groups.values()];
  if (groupBy === "time") list.sort((a, b) => b.order - a.order);
  else list.sort((a, b) => b.threads.length - a.threads.length || a.title.localeCompare(b.title));
  return list;
}

/** One rendered row of a grouped list, flat so a virtualizer can lay it out. */
export type GroupRow =
  | { kind: "summary"; key: string }
  | { kind: "group"; key: string; group: ThreadGroup; expanded: boolean }
  | { kind: "thread"; key: string; thread: Thread }
  | { kind: "more"; key: string; group: ThreadGroup; /** Threads the next "Show more" adds. */ next: number };

/**
 * Flatten groups into rows: a summary line, a header per group and, under
 * each open group, its first `limitOf(key)` threads and a "Show more" row.
 */
export function groupRows(
  groups: ThreadGroup[],
  expanded: ReadonlySet<string>,
  limitOf: (groupKey: string) => number,
  pageSize: number,
): GroupRow[] {
  const rows: GroupRow[] = [{ kind: "summary", key: "summary" }];
  for (const group of groups) {
    const isOpen = expanded.has(group.key);
    rows.push({ kind: "group", key: `group:${group.key}`, group, expanded: isOpen });
    if (!isOpen) continue;
    const limit = limitOf(group.key);
    const shown = Math.min(limit, group.threads.length);
    for (let i = 0; i < shown; i++) {
      const thread = group.threads[i]!;
      rows.push({ kind: "thread", key: `thread:${thread.id}`, thread });
    }
    if (group.threads.length > shown) {
      rows.push({ kind: "more", key: `more:${group.key}`, group, next: Math.min(pageSize, group.threads.length - shown) });
    }
  }
  return rows;
}
