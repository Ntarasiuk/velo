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

/** A per-category bundle from the user's bundle rules, listed above the stream in the "All" inbox. */
export interface RuleBundle {
  category: string;
  count: number;
  latestSender: string | null;
  latestSubject: string | null;
  expanded: boolean;
  /** The bundle's loaded threads; empty while collapsed. */
  threads: Thread[];
}

/** Where a row sits in its section's card, for borders and rounded corners. */
interface CardPlace {
  /** Top row of the card: rounded top, no divider above. */
  first: boolean;
  /** Bottom row of the card: rounded bottom. */
  last: boolean;
}

/** One rendered row of the stream, flat so a virtualizer can lay it out. */
export type StreamRow =
  | { kind: "ruleBundle"; key: string; bundle: RuleBundle }
  | { kind: "ruleBundleThread"; key: string; thread: Thread; category: string }
  | { kind: "section"; key: string; section: StreamSection }
  | ({
      kind: "thread";
      key: string;
      thread: Thread;
      /** Inside an open bundle: the first thread under it, or a later one (whose divider is indented). */
      nested: false | "first" | "rest";
    } & CardPlace)
  | ({ kind: "bundle"; key: string; item: StreamItem & { kind: "bundle" | "senderBundle" }; expanded: boolean } & CardPlace);

/** Rule bundles and their open threads, as rows. */
export function ruleBundleRows(bundles: RuleBundle[]): StreamRow[] {
  const rows: StreamRow[] = [];
  for (const bundle of bundles) {
    rows.push({ kind: "ruleBundle", key: `rule:${bundle.category}`, bundle });
    if (!bundle.expanded) continue;
    for (const thread of bundle.threads) {
      rows.push({ kind: "ruleBundleThread", key: `rule:${bundle.category}:${thread.id}`, thread, category: bundle.category });
    }
  }
  return rows;
}

/**
 * Flatten sections into rows: a header per section, then its card's rows,
 * with the threads of each open bundle right under the bundle.
 */
export function streamRows(sections: StreamSection[], expanded: ReadonlySet<string>): StreamRow[] {
  const rows: StreamRow[] = [];
  for (const section of sections) {
    rows.push({ kind: "section", key: `section:${section.key}`, section });
    const cardStart = rows.length;
    for (const item of section.items) {
      if (item.kind === "thread") {
        rows.push({ kind: "thread", key: `thread:${item.thread.id}`, thread: item.thread, nested: false, first: false, last: false });
        continue;
      }
      const isOpen = expanded.has(item.key);
      rows.push({ kind: "bundle", key: `bundle:${item.key}`, item, expanded: isOpen, first: false, last: false });
      if (!isOpen) continue;
      item.threads.forEach((thread, i) => {
        rows.push({ kind: "thread", key: `thread:${thread.id}`, thread, nested: i === 0 ? "first" : "rest", first: false, last: false });
      });
    }
    if (rows.length > cardStart) {
      (rows[cardStart] as CardPlace).first = true;
      (rows[rows.length - 1] as CardPlace).last = true;
    }
  }
  return rows;
}
