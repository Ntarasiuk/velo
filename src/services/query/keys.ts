/**
 * Query keys, built from the view they describe. Invalidation works on
 * prefixes, so each family starts with a fixed segment: `["threads", "list"]`
 * covers every thread list, `["counts"]` every badge, and so on.
 */

/**
 * What a thread list shows. Every field that changes the SQL is part of the
 * key. `readFilter` is in every kind: the list's live query hides rows that
 * stop matching it (marking one read under "Unread") at once.
 */
export type ThreadViewKey =
  | {
      kind: "label";
      accountId: string | null;
      /** Gmail label id; "" for every thread (All Mail). */
      labelId: string;
      readFilter: "all" | "read" | "unread";
      unreadFirst: boolean;
      /** Load the whole folder (grouping, select-all) instead of pages. */
      full: boolean;
    }
  | {
      kind: "category";
      accountId: string | null;
      category: string;
      readFilter: "all" | "read" | "unread";
      unreadFirst: boolean;
      full: boolean;
    }
  | {
      kind: "smartFolder";
      accountId: string | null;
      folderId: string;
      query: string;
      readFilter: "all" | "read" | "unread";
      full: boolean;
    }
  | { kind: "pile"; accountId: string | null; pile: "reply_later" | "set_aside" | "needs_you"; readFilter: "all" | "read" | "unread" }
  | {
      kind: "search";
      accountId: string | null;
      /** Identifies one set of hits; the ids themselves stay out of the key. */
      hits: number;
      readFilter: "all" | "read" | "unread";
    };

export const queryKeys = {
  threads: {
    all: ["threads"] as const,
    lists: () => ["threads", "list"] as const,
    list: (view: ThreadViewKey) => ["threads", "list", view] as const,
    /** Per-row extras of a loaded list: categories, follow-ups, attachment previews. */
    meta: () => ["threads", "meta"] as const,
    categoriesOf: (accountId: string | null, ids: string) => ["threads", "meta", "categories", accountId, ids] as const,
    followUpsOf: (accountId: string | null, ids: string) => ["threads", "meta", "followUps", accountId, ids] as const,
    previewsOf: (ids: string) => ["threads", "meta", "previews", ids] as const,
  },
  counts: {
    all: ["counts"] as const,
    categoryUnread: (accountId: string | null) => ["counts", "categoryUnread", accountId] as const,
    smartFolderUnread: (accountId: string | null, folders: string) => ["counts", "smartFolderUnread", accountId, folders] as const,
    /** Screener and pile badges. */
    hey: () => ["counts", "hey"] as const,
  },
  bundles: {
    all: ["bundles"] as const,
    rules: (accountId: string) => ["bundles", "rules", accountId] as const,
    held: (accountId: string) => ["bundles", "held", accountId] as const,
    senders: () => ["bundles", "senders"] as const,
  },
  hey: {
    all: ["hey"] as const,
    screener: () => ["hey", "screener"] as const,
    clips: () => ["hey", "clips"] as const,
    workflows: () => ["hey", "workflows"] as const,
    workflowCards: (workflowId: string) => ["hey", "workflowCards", workflowId] as const,
    feed: () => ["hey", "feed"] as const,
  },
};

/** True for the key of a pile list (Reply Later, Set Aside). */
export function isPileListKey(key: readonly unknown[]): boolean {
  const view = key[2] as ThreadViewKey | undefined;
  return key[0] === "threads" && key[1] === "list" && view?.kind === "pile";
}

/**
 * A short, stable signature for a list of ids, so keys that depend on the
 * loaded rows stay small even for a 16k-thread folder.
 */
export function idsSignature(ids: string): string {
  // FNV-1a over the joined ids, plus the length to make collisions harmless in practice.
  let h = 0x811c9dc5;
  for (let i = 0; i < ids.length; i++) {
    h ^= ids.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${ids.length}:${(h >>> 0).toString(36)}`;
}
