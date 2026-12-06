import { getDb } from "./connection";
import { screenerEnabledSync } from "../screener/state";

/**
 * The message whose sender represents a thread in a list: the newest one from
 * someone else. A thread you replied to last still shows who you are talking
 * to; only a thread with no one else in it falls back to your own message.
 */
export const DISPLAY_MESSAGE = `(SELECT m2.id FROM messages m2
  WHERE m2.account_id = t.account_id AND m2.thread_id = t.id
  ORDER BY (LOWER(COALESCE(m2.from_address, '')) IN (
    SELECT LOWER(email) FROM accounts UNION SELECT LOWER(email) FROM send_as_aliases
  )) ASC, m2.date DESC
  LIMIT 1)`;

/**
 * A thread's label ids in one column (unit-separator joined). List queries
 * select it so mapping a whole folder does not read the entire thread_labels
 * table across the IPC bridge. The (account_id, thread_id, label_id) primary
 * key makes it an index seek per row.
 */
export const LABEL_IDS = `(SELECT group_concat(lx.label_id, char(31)) FROM thread_labels lx
  WHERE lx.account_id = t.account_id AND lx.thread_id = t.id) AS label_ids`;

/** Split a `label_ids` column; null means the thread has no labels. */
export function splitLabelIds(value: string | null): string[] {
  return value ? value.split("\u001f") : [];
}

export interface DbThread {
  id: string;
  account_id: string;
  subject: string | null;
  snippet: string | null;
  last_message_at: number | null;
  message_count: number;
  is_read: number;
  is_starred: number;
  is_important: number;
  has_attachments: number;
  is_snoozed: number;
  snooze_until: number | null;
  is_pinned: number;
  is_muted: number;
  from_name: string | null;
  from_address: string | null;
  /** Present on list queries (see LABEL_IDS). */
  label_ids?: string | null;
}

export type ReadFilter = "all" | "read" | "unread";

// Filtering by read state has to happen here, not on the loaded page: the
// newest 50 threads can all be read while hundreds of older ones are not.
const readClause = (filter: ReadFilter) =>
  filter === "unread" ? " AND t.is_read = 0" : filter === "read" ? " AND t.is_read = 1" : "";

/**
 * Inbox only, while the Screener is on: hide threads whose sender is waiting
 * for a decision or was screened out. `m` is the display message.
 */
const SCREEN_CLAUSE = ` AND NOT EXISTS (SELECT 1 FROM sender_rules sr
  WHERE sr.email = LOWER(m.from_address) AND sr.decision <> 'in')`;
export const screenClause = (labelId: string | undefined) =>
  labelId === "INBOX" && screenerEnabledSync() ? SCREEN_CLAUSE : "";

export async function getThreadsForAccount(
  accountId: string | null,
  labelId?: string,
  limit = 50,
  offset = 0,
  readFilter: ReadFilter = "all",
  unreadFirst = false,
): Promise<DbThread[]> {
  const db = await getDb();
  const read = readClause(readFilter);
  const order = unreadFirst ? " t.is_read ASC," : "";
  if (labelId) {
    return db.select<DbThread[]>(
      `SELECT t.*, m.from_name, m.from_address, ${LABEL_IDS} FROM threads t
       INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
       LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
         AND m.id = ${DISPLAY_MESSAGE}
       WHERE ($1 IS NULL OR t.account_id = $1) AND tl.label_id = $2${read}${screenClause(labelId)}
       GROUP BY t.account_id, t.id
       ORDER BY t.is_pinned DESC,${order} t.last_message_at DESC
       LIMIT $3 OFFSET $4`,
      [accountId, labelId, limit, offset],
    );
  }
  return db.select<DbThread[]>(
    `SELECT t.*, m.from_name, m.from_address, ${LABEL_IDS} FROM threads t
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.id = ${DISPLAY_MESSAGE}
     WHERE ($1 IS NULL OR t.account_id = $1)${read}
     ORDER BY t.is_pinned DESC,${order} t.last_message_at DESC LIMIT $2 OFFSET $3`,
    [accountId, limit, offset],
  );
}

export async function getThreadsForCategory(
  accountId: string | null,
  category: string,
  limit = 50,
  offset = 0,
  readFilter: ReadFilter = "all",
  unreadFirst = false,
): Promise<DbThread[]> {
  const db = await getDb();
  const read = readClause(readFilter);
  const order = unreadFirst ? " t.is_read ASC," : "";
  if (category === "Primary") {
    // Primary includes threads with NULL category (uncategorized)
    return db.select<DbThread[]>(
      `SELECT t.*, m.from_name, m.from_address, ${LABEL_IDS} FROM threads t
       INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
       LEFT JOIN thread_categories tc ON tc.account_id = t.account_id AND tc.thread_id = t.id
       LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
         AND m.id = ${DISPLAY_MESSAGE}
       WHERE ($1 IS NULL OR t.account_id = $1) AND tl.label_id = 'INBOX' AND (tc.category IS NULL OR tc.category = 'Primary')${read}${screenClause("INBOX")}
       GROUP BY t.account_id, t.id
       ORDER BY t.is_pinned DESC,${order} t.last_message_at DESC
       LIMIT $2 OFFSET $3`,
      [accountId, limit, offset],
    );
  }
  return db.select<DbThread[]>(
    `SELECT t.*, m.from_name, m.from_address, ${LABEL_IDS} FROM threads t
     INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
     INNER JOIN thread_categories tc ON tc.account_id = t.account_id AND tc.thread_id = t.id
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.id = ${DISPLAY_MESSAGE}
     WHERE ($1 IS NULL OR t.account_id = $1) AND tl.label_id = 'INBOX' AND tc.category = $2${read}${screenClause("INBOX")}
     GROUP BY t.account_id, t.id
     ORDER BY t.is_pinned DESC,${order} t.last_message_at DESC
     LIMIT $3 OFFSET $4`,
    [accountId, category, limit, offset],
  );
}

/** Threads by id, newest first. Ids are not unique across accounts, so pass the account when there is one. */
export async function getThreadsByIds(ids: string[], accountId: string | null): Promise<DbThread[]> {
  if (ids.length === 0) return [];
  const db = await getDb();
  const out: DbThread[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const batch = ids.slice(i, i + 200);
    const placeholders = batch.map((_, n) => `$${n + 2}`).join(",");
    out.push(
      ...(await db.select<DbThread[]>(
        `SELECT t.*, m.from_name, m.from_address, ${LABEL_IDS} FROM threads t
         LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
           AND m.id = ${DISPLAY_MESSAGE}
         WHERE ($1 IS NULL OR t.account_id = $1) AND t.id IN (${placeholders})`,
        [accountId, ...batch],
      )),
    );
  }
  return out.sort((a, b) => (b.last_message_at ?? 0) - (a.last_message_at ?? 0));
}

export async function upsertThread(thread: {
  id: string;
  accountId: string;
  subject: string | null;
  snippet: string | null;
  lastMessageAt: number | null;
  messageCount: number;
  isRead: boolean;
  isStarred: boolean;
  isImportant: boolean;
  hasAttachments: boolean;
}): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO threads (id, account_id, subject, snippet, last_message_at, message_count, is_read, is_starred, is_important, has_attachments)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT(account_id, id) DO UPDATE SET
       subject = $3, snippet = $4, last_message_at = $5, message_count = $6,
       is_read = $7, is_starred = $8, is_important = $9, has_attachments = $10`,
    [
      thread.id,
      thread.accountId,
      thread.subject,
      thread.snippet,
      thread.lastMessageAt,
      thread.messageCount,
      thread.isRead ? 1 : 0,
      thread.isStarred ? 1 : 0,
      thread.isImportant ? 1 : 0,
      thread.hasAttachments ? 1 : 0,
    ],
  );
}

export async function setThreadLabels(
  accountId: string,
  threadId: string,
  labelIds: string[],
): Promise<void> {
  const db = await getDb();
  // Remove existing labels
  await db.execute(
    "DELETE FROM thread_labels WHERE account_id = $1 AND thread_id = $2",
    [accountId, threadId],
  );
  // Insert new labels
  for (const labelId of labelIds) {
    await db.execute(
      "INSERT OR IGNORE INTO thread_labels (account_id, thread_id, label_id) VALUES ($1, $2, $3)",
      [accountId, threadId, labelId],
    );
  }
}

export async function getThreadLabelIds(
  accountId: string,
  threadId: string,
): Promise<string[]> {
  const db = await getDb();
  const rows = await db.select<{ label_id: string }[]>(
    "SELECT label_id FROM thread_labels WHERE account_id = $1 AND thread_id = $2",
    [accountId, threadId],
  );
  return rows.map((r) => r.label_id);
}

export async function getThreadById(
  accountId: string,
  threadId: string,
): Promise<DbThread | undefined> {
  const db = await getDb();
  const rows = await db.select<DbThread[]>(
    `SELECT t.*, m.from_name, m.from_address FROM threads t
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.id = ${DISPLAY_MESSAGE}
     WHERE t.account_id = $1 AND t.id = $2
     LIMIT 1`,
    [accountId, threadId],
  );
  return rows[0];
}

export async function getThreadCountForAccount(accountId: string): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ count: number }[]>(
    "SELECT COUNT(*) as count FROM threads WHERE account_id = $1",
    [accountId],
  );
  return rows[0]?.count ?? 0;
}

export async function getUnreadInboxCount(): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ count: number }[]>(
    `SELECT COUNT(*) as count FROM threads t
     INNER JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id
     LEFT JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
       AND m.id = ${DISPLAY_MESSAGE}
     WHERE tl.label_id = 'INBOX' AND t.is_read = 0${screenClause("INBOX")}`,
  );
  return rows[0]?.count ?? 0;
}

export async function deleteThread(
  accountId: string,
  threadId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "DELETE FROM threads WHERE account_id = $1 AND id = $2",
    [accountId, threadId],
  );
}

/**
 * Deletes threads whose last message is at or after `sinceMs` and that aren't in `keep`. Trash, Spam,
 * local drafts and threads with queued changes are kept. Returns how many were deleted.
 */
export async function pruneThreadsNotIn(accountId: string, keep: Set<string>, sinceMs: number): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ id: string }[]>(
    `SELECT t.id FROM threads t
     WHERE t.account_id = $1 AND t.last_message_at >= $2
       AND NOT EXISTS (SELECT 1 FROM thread_labels tl WHERE tl.account_id = t.account_id AND tl.thread_id = t.id
                       AND tl.label_id IN ('TRASH','SPAM','DRAFT'))
       AND NOT EXISTS (SELECT 1 FROM pending_operations p WHERE p.account_id = t.account_id AND p.resource_id = t.id
                       AND p.status IN ('pending','executing'))`,
    [accountId, sinceMs],
  );
  const gone = rows.map((r) => r.id).filter((id) => !keep.has(id));
  for (const id of gone) await deleteThread(accountId, id);
  return gone.length;
}

export async function deleteAllThreadsForAccount(
  accountId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "DELETE FROM threads WHERE account_id = $1",
    [accountId],
  );
}

export async function pinThread(
  accountId: string,
  threadId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE threads SET is_pinned = 1 WHERE account_id = $1 AND id = $2",
    [accountId, threadId],
  );
}

export async function unpinThread(
  accountId: string,
  threadId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE threads SET is_pinned = 0 WHERE account_id = $1 AND id = $2",
    [accountId, threadId],
  );
}

export async function muteThread(
  accountId: string,
  threadId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE threads SET is_muted = 1 WHERE account_id = $1 AND id = $2",
    [accountId, threadId],
  );
}

export async function unmuteThread(
  accountId: string,
  threadId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE threads SET is_muted = 0 WHERE account_id = $1 AND id = $2",
    [accountId, threadId],
  );
}

export async function getMutedThreadIds(
  accountId: string,
): Promise<Set<string>> {
  const db = await getDb();
  const rows = await db.select<{ id: string }[]>(
    "SELECT id FROM threads WHERE account_id = $1 AND is_muted = 1",
    [accountId],
  );
  return new Set(rows.map((r) => r.id));
}

/** Which of these thread ids are stored for the account. */
export async function getExistingThreadIds(accountId: string, threadIds: string[]): Promise<Set<string>> {
  const db = await getDb();
  const unique = [...new Set(threadIds)];
  const out = new Set<string>();
  for (let i = 0; i < unique.length; i += 400) {
    const chunk = unique.slice(i, i + 400);
    const ph = chunk.map((_, idx) => `$${idx + 2}`).join(", ");
    const rows = await db.select<{ id: string }[]>(
      `SELECT id FROM threads WHERE account_id = $1 AND id IN (${ph})`,
      [accountId, ...chunk],
    );
    for (const r of rows) out.add(r.id);
  }
  return out;
}

/** What a thread looks like after `recomputeThreadFromMessages`. */
export interface ThreadAggregate {
  labelIds: string[];
  messageCount: number;
  isRead: boolean;
  /** Sender and List-Unsubscribe of the newest message, for rule-based categorization. */
  lastFromAddress: string | null;
  lastListUnsubscribe: string | null;
}

/**
 * Rebuild a thread's row and labels from its stored messages, the way a full
 * thread fetch would: subject from the first message, snippet and date from
 * the last, labels the union of every message's labels, read only when every
 * message is. A thread with no messages left is deleted (returns null).
 */
export async function recomputeThreadFromMessages(
  accountId: string,
  threadId: string,
): Promise<ThreadAggregate | null> {
  const db = await getDb();
  const rows = await db.select<
    {
      id: string;
      subject: string | null;
      snippet: string | null;
      date: number;
      is_read: number;
      is_starred: number;
      label_ids: string | null;
      from_address: string | null;
      list_unsubscribe: string | null;
      has_attachments: number;
    }[]
  >(
    `SELECT m.id, m.subject, m.snippet, m.date, m.is_read, m.is_starred, m.label_ids, m.from_address, m.list_unsubscribe,
       EXISTS (SELECT 1 FROM attachments a WHERE a.account_id = m.account_id AND a.message_id = m.id) AS has_attachments
     FROM messages m WHERE m.account_id = $1 AND m.thread_id = $2
     ORDER BY m.date ASC, m.internal_date ASC`,
    [accountId, threadId],
  );

  if (rows.length === 0) {
    await db.execute("DELETE FROM thread_labels WHERE account_id = $1 AND thread_id = $2", [accountId, threadId]);
    await deleteThread(accountId, threadId);
    return null;
  }

  const labels = new Set<string>();
  let isRead = true;
  let isStarred = false;
  let hasAttachments = false;
  for (const r of rows) {
    let ids: string[] | null = null;
    if (r.label_ids) {
      try {
        const parsed: unknown = JSON.parse(r.label_ids);
        if (Array.isArray(parsed)) ids = parsed.filter((x): x is string => typeof x === "string");
      } catch {
        ids = null;
      }
    }
    if (ids) {
      for (const l of ids) labels.add(l);
      if (ids.includes("UNREAD")) isRead = false;
      if (ids.includes("STARRED")) isStarred = true;
    } else {
      if (!r.is_read) isRead = false;
      if (r.is_starred) isStarred = true;
    }
    if (r.has_attachments) hasAttachments = true;
  }
  const first = rows[0]!;
  const last = rows[rows.length - 1]!;

  await upsertThread({
    id: threadId,
    accountId,
    subject: first.subject,
    snippet: last.snippet,
    lastMessageAt: last.date,
    messageCount: rows.length,
    isRead,
    isStarred,
    isImportant: labels.has("IMPORTANT"),
    hasAttachments,
  });
  const labelIds = [...labels];
  await setThreadLabels(accountId, threadId, labelIds);

  return {
    labelIds,
    messageCount: rows.length,
    isRead,
    lastFromAddress: last.from_address,
    lastListUnsubscribe: last.list_unsubscribe,
  };
}
