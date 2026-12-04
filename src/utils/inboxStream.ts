import type { Thread } from "@/stores/threadStore";
import { timeBucket } from "./threadGrouping";

export const BUNDLE_CATEGORIES = ["Promotions", "Social", "Updates", "Newsletters"] as const;
export type BundleCategory = (typeof BUNDLE_CATEGORIES)[number];

export type StreamItem =
  | { kind: "thread"; thread: Thread }
  | { kind: "bundle"; key: string; category: BundleCategory; threads: Thread[]; unreadCount: number }
  | { kind: "senderBundle"; key: string; email: string; name: string; threads: Thread[]; unreadCount: number };

export interface StreamOptions {
  /** Section by unread ("New for you") and read ("Previously seen") instead of by date. */
  seenSplit?: boolean;
  /** Lower-cased addresses whose threads collapse into one row per section. */
  bundledSenders?: Set<string>;
}

export interface StreamSection {
  key: string;
  title: string;
  items: StreamItem[];
  /** Every thread in the section, bundled ones included. */
  threads: Thread[];
}

const isBundleCategory = (c: string | undefined): c is BundleCategory =>
  !!c && (BUNDLE_CATEGORIES as readonly string[]).includes(c);

/**
 * Lay threads out as dated sections (pinned first). With `categoryOf`, the
 * low-priority categories collapse into one bundle row per section, placed
 * where that category's newest thread would have been.
 */
export function buildStream(
  threads: Thread[],
  categoryOf: ((threadId: string) => string | undefined) | null,
  now = Date.now(),
  options: StreamOptions = {},
): StreamSection[] {
  type Bundle = StreamItem & { kind: "bundle" | "senderBundle" };
  const sections = new Map<string, StreamSection & { bundles: Map<string, Bundle> }>();

  for (const thread of threads) {
    const bucket = thread.isPinned
      ? { key: "pinned", title: "Pinned" }
      : options.seenSplit
        ? thread.isRead
          ? { key: "seen", title: "Previously seen" }
          : { key: "new", title: "New for you" }
        : timeBucket(thread.lastMessageAt, now);
    let section = sections.get(bucket.key);
    if (!section) {
      section = { key: bucket.key, title: bucket.title, items: [], threads: [], bundles: new Map() };
      sections.set(bucket.key, section);
    }
    section.threads.push(thread);

    const sender = thread.fromAddress?.toLowerCase();
    if (!thread.isPinned && sender && options.bundledSenders?.has(sender)) {
      let bundle = section.bundles.get(sender);
      if (!bundle) {
        bundle = {
          kind: "senderBundle",
          key: `${bucket.key}:${sender}`,
          email: sender,
          name: thread.fromName ?? sender,
          threads: [],
          unreadCount: 0,
        };
        section.bundles.set(sender, bundle);
        section.items.push(bundle);
      }
      bundle.threads.push(thread);
      if (!thread.isRead) bundle.unreadCount++;
      continue;
    }

    const category = thread.isPinned ? undefined : categoryOf?.(thread.id);
    if (isBundleCategory(category)) {
      let bundle = section.bundles.get(category);
      if (!bundle) {
        bundle = { kind: "bundle", key: `${bucket.key}:${category}`, category, threads: [], unreadCount: 0 };
        section.bundles.set(category, bundle);
        section.items.push(bundle);
      }
      bundle.threads.push(thread);
      if (!thread.isRead) bundle.unreadCount++;
    } else {
      section.items.push({ kind: "thread", thread });
    }
  }

  const list = [...sections.values()].map(({ bundles: _bundles, ...section }) => section);
  if (options.seenSplit) {
    const order = ["pinned", "new", "seen"];
    list.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  }
  return list;
}

/** "Ada, Shop, Sam" — distinct sender names of a bundle, newest first. */
export function bundleSenders(threads: Thread[], max = 6): string {
  const names: string[] = [];
  for (const t of threads) {
    const name = t.fromName ?? t.fromAddress ?? "Unknown";
    if (!names.includes(name)) names.push(name);
    if (names.length === max) break;
  }
  return names.join(", ");
}
