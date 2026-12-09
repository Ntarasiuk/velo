import { getDb } from "./connection";

export interface DbMessage {
  id: string;
  account_id: string;
  thread_id: string;
  from_address: string | null;
  from_name: string | null;
  to_addresses: string | null;
  cc_addresses: string | null;
  bcc_addresses: string | null;
  reply_to: string | null;
  subject: string | null;
  snippet: string | null;
  date: number;
  is_read: number;
  is_starred: number;
  body_html: string | null;
  body_text: string | null;
  body_cached: number;
  raw_size: number | null;
  internal_date: number | null;
  list_unsubscribe: string | null;
  list_unsubscribe_post: string | null;
  auth_results: string | null;
  message_id_header: string | null;
  references_header: string | null;
  in_reply_to_header: string | null;
  imap_uid: number | null;
  imap_folder: string | null;
  /** JSON array of Gmail label ids; null when not known (IMAP, or synced before it was stored). */
  label_ids?: string | null;
}

/** SQLite allows 999 bound variables; stay well under it. */
const IN_CHUNK = 400;

function chunks<T>(items: T[], size = IN_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const placeholders = (count: number, from: number) =>
  Array.from({ length: count }, (_, i) => `$${i + from}`).join(", ");

export function encodeLabelIds(labelIds: string[]): string {
  return JSON.stringify(labelIds);
}

/** Null when the column is empty or unreadable: the labels are unknown. */
export function decodeLabelIds(value: string | null | undefined): string[] | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : null;
  } catch {
    return null;
  }
}

export async function getMessagesForThread(
  accountId: string,
  threadId: string,
): Promise<DbMessage[]> {
  const db = await getDb();
  return db.select<DbMessage[]>(
    // Threads merged into this one read as part of it. Two index lookups: an OR here made
    // SQLite walk every message of the account by date.
    `SELECT * FROM messages WHERE account_id = $1 AND thread_id = $2
     UNION ALL
     SELECT m.* FROM thread_extras x CROSS JOIN messages m
       ON m.account_id = x.account_id AND m.thread_id = x.thread_id
       WHERE x.account_id = $1 AND x.merged_into = $2
     ORDER BY date ASC`,
    [accountId, threadId],
  );
}

export async function upsertMessage(msg: {
  id: string;
  accountId: string;
  threadId: string;
  fromAddress: string | null;
  fromName: string | null;
  toAddresses: string | null;
  ccAddresses: string | null;
  bccAddresses: string | null;
  replyTo: string | null;
  subject: string | null;
  snippet: string | null;
  date: number;
  isRead: boolean;
  isStarred: boolean;
  bodyHtml: string | null;
  bodyText: string | null;
  rawSize: number | null;
  internalDate: number | null;
  listUnsubscribe?: string | null;
  listUnsubscribePost?: string | null;
  authResults?: string | null;
  messageIdHeader?: string | null;
  referencesHeader?: string | null;
  inReplyToHeader?: string | null;
  imapUid?: number | null;
  imapFolder?: string | null;
  /** Gmail label ids of this message; leaves the stored ones alone when omitted. */
  labelIds?: string[] | null;
}): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO messages (id, account_id, thread_id, from_address, from_name, to_addresses, cc_addresses, bcc_addresses, reply_to, subject, snippet, date, is_read, is_starred, body_html, body_text, body_cached, raw_size, internal_date, list_unsubscribe, list_unsubscribe_post, auth_results, message_id_header, references_header, in_reply_to_header, imap_uid, imap_folder, label_ids)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28)
     ON CONFLICT(account_id, id) DO UPDATE SET
       from_address = $4, from_name = $5, to_addresses = $6, cc_addresses = $7,
       bcc_addresses = $8, reply_to = $9, subject = $10, snippet = $11,
       date = $12, is_read = $13, is_starred = $14,
       body_html = COALESCE($15, body_html), body_text = COALESCE($16, body_text),
       body_cached = CASE WHEN $15 IS NOT NULL THEN 1 ELSE body_cached END,
       raw_size = $18, internal_date = $19, list_unsubscribe = $20, list_unsubscribe_post = $21,
       auth_results = $22, message_id_header = COALESCE($23, message_id_header),
       references_header = COALESCE($24, references_header),
       in_reply_to_header = COALESCE($25, in_reply_to_header),
       imap_uid = COALESCE($26, imap_uid), imap_folder = COALESCE($27, imap_folder),
       label_ids = COALESCE($28, label_ids)`,
    [
      msg.id,
      msg.accountId,
      msg.threadId,
      msg.fromAddress,
      msg.fromName,
      msg.toAddresses,
      msg.ccAddresses,
      msg.bccAddresses,
      msg.replyTo,
      msg.subject,
      msg.snippet,
      msg.date,
      msg.isRead ? 1 : 0,
      msg.isStarred ? 1 : 0,
      msg.bodyHtml,
      msg.bodyText,
      msg.bodyHtml ? 1 : 0,
      msg.rawSize,
      msg.internalDate,
      msg.listUnsubscribe ?? null,
      msg.listUnsubscribePost ?? null,
      msg.authResults ?? null,
      msg.messageIdHeader ?? null,
      msg.referencesHeader ?? null,
      msg.inReplyToHeader ?? null,
      msg.imapUid ?? null,
      msg.imapFolder ?? null,
      msg.labelIds ? encodeLabelIds(msg.labelIds) : null,
    ],
  );
}

export interface MessageLabelState {
  id: string;
  thread_id: string;
  label_ids: string | null;
}

/** Every stored message of these threads with its Gmail labels (null when unknown). */
export async function getMessageLabelStates(
  accountId: string,
  threadIds: string[],
): Promise<MessageLabelState[]> {
  const db = await getDb();
  const out: MessageLabelState[] = [];
  for (const chunk of chunks([...new Set(threadIds)])) {
    out.push(
      ...(await db.select<MessageLabelState[]>(
        `SELECT id, thread_id, label_ids FROM messages
         WHERE account_id = $1 AND thread_id IN (${placeholders(chunk.length, 2)})`,
        [accountId, ...chunk],
      )),
    );
  }
  return out;
}

/** Labels to add to and remove from messages (the shape of a Gmail modify call). */
export interface MessageLabelChange {
  add: string[];
  remove: string[];
}

/** Whether a message with these labels (null: unknown) would be changed by this. */
function needsChange(labels: string[] | null, change: MessageLabelChange): boolean {
  if (!labels) return true;
  return change.remove.some((l) => labels.includes(l)) || change.add.some((l) => !labels.includes(l));
}

/**
 * Message ids per thread, for threads whose messages are all stored. A thread missing some
 * is left out, so callers change it as a whole thread instead of only the messages on hand.
 * With `change`, only the messages it would actually change are kept (unknown labels count as
 * changing); a thread where none would is kept whole, since its stored labels are then stale.
 */
export async function getMessageIdsForThreads(
  accountId: string,
  threadIds: string[],
  change?: MessageLabelChange,
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const changing = new Map<string, string[]>();
  for (const row of await getMessageLabelStates(accountId, threadIds)) {
    const ids = out.get(row.thread_id);
    if (ids) ids.push(row.id);
    else out.set(row.thread_id, [row.id]);
    if (change && needsChange(decodeLabelIds(row.label_ids), change)) {
      const c = changing.get(row.thread_id);
      if (c) c.push(row.id);
      else changing.set(row.thread_id, [row.id]);
    }
  }
  const db = await getDb();
  for (const chunk of chunks([...out.keys()])) {
    const rows = await db.select<{ id: string; message_count: number }[]>(
      `SELECT id, message_count FROM threads WHERE account_id = $1 AND id IN (${placeholders(chunk.length, 2)})`,
      [accountId, ...chunk],
    );
    for (const r of rows) if ((out.get(r.id)?.length ?? 0) < r.message_count) out.delete(r.id);
  }
  for (const [threadId, c] of changing) if (out.has(threadId)) out.set(threadId, c);
  return out;
}

/**
 * Apply a label change made here to the stored labels of these threads' messages, so they stay
 * true until sync echoes it back (bulk changes read them to skip messages already done).
 * Messages whose labels are unknown stay unknown.
 */
export async function applyLabelChangeToStoredMessages(
  accountId: string,
  threadIds: string[],
  change: MessageLabelChange,
): Promise<void> {
  if (threadIds.length === 0 || (change.add.length === 0 && change.remove.length === 0)) return;
  const db = await getDb();
  for (const chunk of chunks([...new Set(threadIds)])) {
    const inThreads = `account_id = $1 AND thread_id IN (${placeholders(chunk.length, 2)}) AND label_ids IS NOT NULL`;
    const n = chunk.length + 2;
    if (change.remove.length > 0) {
      const removing = change.remove.map((_, i) => `$${n + i}`).join(", ");
      await db.execute(
        `UPDATE messages SET label_ids = (SELECT json_group_array(value) FROM json_each(messages.label_ids) WHERE value NOT IN (${removing}))
         WHERE ${inThreads} AND EXISTS (SELECT 1 FROM json_each(messages.label_ids) WHERE value IN (${removing}))`,
        [accountId, ...chunk, ...change.remove],
      );
    }
    for (const label of change.add) {
      await db.execute(
        `UPDATE messages SET label_ids = json_insert(label_ids, '$[#]', $${n})
         WHERE ${inThreads} AND NOT EXISTS (SELECT 1 FROM json_each(messages.label_ids) WHERE value = $${n})`,
        [accountId, ...chunk, label],
      );
    }
  }
}

/** Store a message's Gmail labels, with the read and starred flags they imply. */
export async function setMessageLabelIds(
  accountId: string,
  messageId: string,
  labelIds: string[],
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE messages SET label_ids = $1, is_read = $2, is_starred = $3 WHERE account_id = $4 AND id = $5",
    [
      encodeLabelIds(labelIds),
      labelIds.includes("UNREAD") ? 0 : 1,
      labelIds.includes("STARRED") ? 1 : 0,
      accountId,
      messageId,
    ],
  );
}

/** Forget the stored labels of these threads' messages, so the next sync re-reads them. */
export async function clearMessageLabelIds(accountId: string, threadIds: string[]): Promise<void> {
  const db = await getDb();
  for (const chunk of chunks([...new Set(threadIds)])) {
    await db.execute(
      `UPDATE messages SET label_ids = NULL WHERE account_id = $1 AND thread_id IN (${placeholders(chunk.length, 2)})`,
      [accountId, ...chunk],
    );
  }
}

/** Forget the stored labels of every message of an account. */
export async function clearAllMessageLabelIds(accountId: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE messages SET label_ids = NULL WHERE account_id = $1 AND label_ids IS NOT NULL", [accountId]);
}

/** Delete messages and their attachment rows. */
export async function deleteMessages(accountId: string, messageIds: string[]): Promise<void> {
  const db = await getDb();
  for (const chunk of chunks([...new Set(messageIds)])) {
    const ph = placeholders(chunk.length, 2);
    await db.execute(`DELETE FROM attachments WHERE account_id = $1 AND message_id IN (${ph})`, [accountId, ...chunk]);
    await db.execute(`DELETE FROM messages WHERE account_id = $1 AND id IN (${ph})`, [accountId, ...chunk]);
  }
}

export async function deleteMessage(
  accountId: string,
  messageId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "DELETE FROM messages WHERE account_id = $1 AND id = $2",
    [accountId, messageId],
  );
}

export async function updateMessageThreadIds(
  accountId: string,
  messageIds: string[],
  threadId: string,
): Promise<void> {
  const db = await getDb();
  // SQLite variable limit is 999; process in chunks
  for (let i = 0; i < messageIds.length; i += 500) {
    const chunk = messageIds.slice(i, i + 500);
    const placeholders = chunk.map((_, idx) => `$${idx + 3}`).join(", ");
    await db.execute(
      `UPDATE messages SET thread_id = $1 WHERE account_id = $2 AND id IN (${placeholders})`,
      [threadId, accountId, ...chunk],
    );
  }
}

export async function deleteAllMessagesForAccount(
  accountId: string,
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "DELETE FROM messages WHERE account_id = $1",
    [accountId],
  );
}

/**
 * Get recent sent messages for an account, matching from_address to account email.
 * Used for writing style analysis.
 */
export async function getRecentSentMessages(
  accountId: string,
  accountEmail: string,
  limit: number = 15,
): Promise<DbMessage[]> {
  const db = await getDb();
  return db.select<DbMessage[]>(
    `SELECT * FROM messages
     WHERE account_id = $1 AND LOWER(from_address) = LOWER($2)
       AND body_text IS NOT NULL AND LENGTH(body_text) > 50
     ORDER BY date DESC LIMIT $3`,
    [accountId, accountEmail, limit],
  );
}

/**
 * In-Reply-To and References for a reply to `ref` (a stored message id, or already a Message-ID header).
 * Returns nothing when the original's Message-ID was never stored: a provider id there would be a bogus header.
 */
export async function getReplyHeaders(
  accountId: string,
  ref: string | null | undefined,
): Promise<{ inReplyTo?: string; references?: string }> {
  if (!ref) return {};
  if (ref.startsWith("<")) return { inReplyTo: ref, references: ref };
  const db = await getDb();
  const rows = await db.select<{ message_id_header: string | null; references_header: string | null }[]>(
    "SELECT message_id_header, references_header FROM messages WHERE account_id = $1 AND id = $2",
    [accountId, ref],
  );
  const header = rows[0]?.message_id_header?.trim();
  if (!header) return {};
  const references = [rows[0]?.references_header?.trim(), header].filter(Boolean).join(" ");
  return { inReplyTo: header, references };
}

/** To and Cc of one stored message, for picking the alias a reply goes out from. */
export async function getMessageAddressing(
  accountId: string,
  id: string,
): Promise<{ to: string | null; cc: string | null } | null> {
  const db = await getDb();
  const rows = await db.select<{ to_addresses: string | null; cc_addresses: string | null }[]>(
    "SELECT to_addresses, cc_addresses FROM messages WHERE account_id = $1 AND (id = $2 OR message_id_header = $2) LIMIT 1",
    [accountId, id],
  );
  return rows[0] ? { to: rows[0].to_addresses, cc: rows[0].cc_addresses } : null;
}
