import { getDb } from "./connection";

export type Actor = "user" | "auto" | "agent";

const CHUNK = 400;

/**
 * One event per thread, with the thread's other party, whether it was unread and how
 * long since its last message, all read at this moment. `at` is in milliseconds.
 */
export async function addInteractions(
  accountId: string,
  threadIds: string[],
  kind: string,
  actor: Actor,
  value: string | null,
  at: number,
): Promise<void> {
  const db = await getDb();
  for (let i = 0; i < threadIds.length; i += CHUNK) {
    const ids = threadIds.slice(i, i + CHUNK);
    const marks = ids.map((_, n) => `$${n + 6}`).join(", ");
    await db.execute(
      `INSERT INTO interaction_events (at, kind, actor, account_id, thread_id, sender_address, was_unread, age_seconds, value)
       SELECT $1, $2, $3, t.account_id, t.id,
         (SELECT LOWER(m.from_address) FROM messages m
           WHERE m.account_id = t.account_id AND m.thread_id = t.id
             AND LOWER(m.from_address) NOT IN (SELECT LOWER(email) FROM accounts UNION SELECT LOWER(email) FROM send_as_aliases)
           ORDER BY m.date DESC LIMIT 1),
         1 - t.is_read,
         CASE WHEN t.last_message_at IS NULL THEN NULL
              ELSE $1 / 1000 - (CASE WHEN t.last_message_at > 100000000000 THEN t.last_message_at / 1000 ELSE t.last_message_at END) END,
         $4
       FROM threads t WHERE t.account_id = $5 AND t.id IN (${marks})`,
      [at, kind, actor, value, accountId, ...ids],
    );
  }
}

/** An event with no thread behind it, such as sending a new message. */
export async function addBareInteraction(accountId: string | null, kind: string, actor: Actor, value: string | null, at: number): Promise<void> {
  const db = await getDb();
  await db.execute(
    "INSERT INTO interaction_events (at, kind, actor, account_id, value) VALUES ($1, $2, $3, $4, $5)",
    [at, kind, actor, accountId, value],
  );
}

export async function threadIdOfMessage(accountId: string, messageId: string): Promise<string | null> {
  const db = await getDb();
  const rows = await db.select<{ thread_id: string }[]>(
    "SELECT thread_id FROM messages WHERE account_id = $1 AND id = $2",
    [accountId, messageId],
  );
  return rows[0]?.thread_id ?? null;
}
