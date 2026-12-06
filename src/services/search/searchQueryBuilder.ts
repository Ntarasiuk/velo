import type { ParsedSearchQuery } from "./searchParser";

/**
 * Turn typed text into a safe FTS5 query: each word or "quoted phrase" becomes a quoted term,
 * so characters like @ - : ( * don't raise a syntax error.
 */
export function toFtsQuery(text: string): string {
  const terms: string[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const term = (m[1] ?? m[2] ?? "").replace(/"/g, "").trim();
    if (term) terms.push(`"${term}"`);
  }
  return terms.join(" ");
}

/** Gmail's search leaves Trash and Spam out unless you ask for them. */
function wantsTrashOrSpam(label: string | undefined): boolean {
  const l = label?.toLowerCase();
  return l === "trash" || l === "spam" || l === "anywhere";
}

interface BuiltQuery {
  sql: string;
  params: unknown[];
}

/**
 * Build a parameterized SQL query from a parsed search query.
 * Returns { sql, params } for safe execution.
 */
export function buildSearchQuery(
  parsed: ParsedSearchQuery,
  accountId?: string,
  limit = 50,
  /** One row per thread (its newest matching message), newest first, so `limit` counts threads. */
  perThread = false,
): BuiltQuery {
  const params: unknown[] = [];
  let paramIdx = 1;

  const whereClauses: string[] = [];
  let needsFts = false;

  // Base query - we'll add FTS join conditionally
  let fromClause = "FROM messages m";

  // Free text search via FTS5
  const ftsQuery = parsed.freeText ? toFtsQuery(parsed.freeText) : "";
  if (ftsQuery) {
    needsFts = true;
    fromClause = "FROM messages_fts JOIN messages m ON m.rowid = messages_fts.rowid";
    whereClauses.push(`messages_fts MATCH $${paramIdx}`);
    params.push(ftsQuery);
    paramIdx++;
  }

  // Account filter
  if (accountId) {
    whereClauses.push(`m.account_id = $${paramIdx}`);
    params.push(accountId);
    paramIdx++;
  }

  // from: operator
  if (parsed.from) {
    whereClauses.push(`(m.from_address LIKE '%' || $${paramIdx} || '%' OR m.from_name LIKE '%' || $${paramIdx} || '%')`);
    params.push(parsed.from);
    paramIdx++;
  }

  // to: operator
  if (parsed.to) {
    whereClauses.push(`m.to_addresses LIKE '%' || $${paramIdx} || '%'`);
    params.push(parsed.to);
    paramIdx++;
  }

  // subject: operator
  if (parsed.subject) {
    whereClauses.push(`m.subject LIKE '%' || $${paramIdx} || '%'`);
    params.push(parsed.subject);
    paramIdx++;
  }

  // has:attachment
  if (parsed.hasAttachment) {
    whereClauses.push(
      `EXISTS (SELECT 1 FROM attachments a WHERE a.account_id = m.account_id AND a.message_id = m.id)`,
    );
  }

  // is:unread
  if (parsed.isUnread) {
    whereClauses.push(`m.is_read = 0`);
  }

  // is:read
  if (parsed.isRead) {
    whereClauses.push(`m.is_read = 1`);
  }

  // is:starred
  if (parsed.isStarred) {
    whereClauses.push(`m.is_starred = 1`);
  }

  // before: date
  if (parsed.before !== undefined) {
    whereClauses.push(`m.date < $${paramIdx}`);
    params.push(parsed.before);
    paramIdx++;
  }

  // after: date
  if (parsed.after !== undefined) {
    whereClauses.push(`m.date > $${paramIdx}`);
    params.push(parsed.after);
    paramIdx++;
  }

  if (!wantsTrashOrSpam(parsed.label)) {
    whereClauses.push(
      `NOT EXISTS (SELECT 1 FROM thread_labels x WHERE x.account_id = m.account_id AND x.thread_id = m.thread_id AND x.label_id IN ('TRASH', 'SPAM'))`,
    );
  }

  // label: operator (system labels by id, user labels by name)
  if (parsed.label && parsed.label.toLowerCase() !== "anywhere") {
    whereClauses.push(
      `EXISTS (SELECT 1 FROM thread_labels tl LEFT JOIN labels l ON l.account_id = tl.account_id AND l.id = tl.label_id WHERE tl.account_id = m.account_id AND tl.thread_id = m.thread_id AND (LOWER(l.name) = LOWER($${paramIdx}) OR LOWER(tl.label_id) = LOWER($${paramIdx})))`,
    );
    params.push(parsed.label);
    paramIdx++;
  }

  const whereStr = whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";
  params.push(limit);

  if (perThread) {
    // SQLite takes the bare columns from the row holding MAX(m.date).
    const sql = `SELECT
    m.id as message_id,
    m.account_id,
    m.thread_id,
    m.subject,
    m.from_name,
    m.from_address,
    m.snippet,
    MAX(m.date) as date,
    0 as rank
  ${fromClause}
  ${whereStr}
  GROUP BY m.account_id, m.thread_id
  ORDER BY date DESC
  LIMIT $${paramIdx}`;
    return { sql, params };
  }

  const orderBy = needsFts ? "ORDER BY rank" : "ORDER BY m.date DESC";
  const sql = `SELECT DISTINCT
    m.id as message_id,
    m.account_id,
    m.thread_id,
    m.subject,
    m.from_name,
    m.from_address,
    m.snippet,
    m.date,
    ${needsFts ? "rank" : "0 as rank"}
  ${fromClause}
  ${whereStr}
  ${orderBy}
  LIMIT $${paramIdx}`;

  return { sql, params };
}
