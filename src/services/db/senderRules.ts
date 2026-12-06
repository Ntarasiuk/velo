import { getDb } from "./connection";

export type SenderDecision = "in" | "out" | "pending";
/** Where a sender's mail goes: inbox proper, the Feed, or the paper trail (Updates). */
export type SenderDestination = "Primary" | "Newsletters" | "Updates";

export interface DbSenderRule {
  email: string;
  decision: SenderDecision;
  destination: SenderDestination | null;
  bundle: number;
  decided_at: number | null;
  created_at: number;
}

/** SQL list of the user's own addresses, lower-cased. */
export const OWN_ADDRESSES = "(SELECT LOWER(email) FROM accounts UNION SELECT LOWER(email) FROM send_as_aliases)";

export async function getSenderRule(email: string): Promise<DbSenderRule | null> {
  const db = await getDb();
  const rows = await db.select<DbSenderRule[]>("SELECT * FROM sender_rules WHERE email = $1", [email.toLowerCase()]);
  return rows[0] ?? null;
}

export async function setSenderRule(
  email: string,
  patch: Partial<Pick<DbSenderRule, "decision" | "destination" | "bundle">>,
): Promise<void> {
  const db = await getDb();
  const key = email.toLowerCase();
  await db.execute("INSERT OR IGNORE INTO sender_rules (email, decision) VALUES ($1, 'in')", [key]);
  if (patch.decision !== undefined) {
    await db.execute("UPDATE sender_rules SET decision = $2, decided_at = unixepoch() WHERE email = $1", [key, patch.decision]);
  }
  if (patch.destination !== undefined) {
    await db.execute("UPDATE sender_rules SET destination = $2 WHERE email = $1", [key, patch.destination]);
  }
  if (patch.bundle !== undefined) {
    await db.execute("UPDATE sender_rules SET bundle = $2 WHERE email = $1", [key, patch.bundle]);
  }
}

/** Addresses whose mail collapses into one row. */
export async function getBundledSenders(): Promise<Set<string>> {
  const db = await getDb();
  const rows = await db.select<{ email: string }[]>("SELECT email FROM sender_rules WHERE bundle = 1");
  return new Set(rows.map((r) => r.email));
}

export interface PendingSender {
  email: string;
  name: string | null;
  thread_count: number;
  latest_subject: string | null;
  latest_snippet: string | null;
  latest_at: number | null;
  /** The newest message's thread, to open it before deciding. */
  latest_account_id: string;
  latest_thread_id: string;
}

/** Senders waiting for a decision, newest first, with their most recent message. */
export async function getPendingSenders(): Promise<PendingSender[]> {
  const db = await getDb();
  // One pass over messages; the bare columns come from each sender's newest message (SQLite's MAX rule).
  return db.select<PendingSender[]>(
    `SELECT sr.email, m.from_name AS name,
       COUNT(DISTINCT m.account_id || '/' || m.thread_id) AS thread_count,
       m.subject AS latest_subject, m.snippet AS latest_snippet, MAX(m.date) AS latest_at,
       m.account_id AS latest_account_id, m.thread_id AS latest_thread_id
     FROM messages m JOIN sender_rules sr ON sr.email = LOWER(m.from_address)
     WHERE sr.decision = 'pending'
     GROUP BY sr.email
     ORDER BY latest_at DESC`,
  );
}

export async function getPendingSenderCount(): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM sender_rules WHERE decision = 'pending'");
  return rows[0]?.n ?? 0;
}

/** Senders someone decided on, most recent decision first. */
export async function getDecidedSenders(limit = 200): Promise<DbSenderRule[]> {
  const db = await getDb();
  return db.select<DbSenderRule[]>(
    "SELECT * FROM sender_rules WHERE decided_at IS NOT NULL AND decision <> 'pending' ORDER BY decided_at DESC LIMIT $1",
    [limit],
  );
}

/** Inbox threads from a sender, as account/thread refs. */
export async function getInboxThreadRefsFromSender(email: string): Promise<{ account_id: string; thread_id: string }[]> {
  const db = await getDb();
  return db.select(
    `SELECT DISTINCT m.account_id, m.thread_id FROM messages m
     JOIN thread_labels tl ON tl.account_id = m.account_id AND tl.thread_id = m.thread_id AND tl.label_id = 'INBOX'
     WHERE LOWER(m.from_address) = $1`,
    [email.toLowerCase()],
  );
}
