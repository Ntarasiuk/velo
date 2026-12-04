import { getDb } from "./connection";

export interface DbClip {
  id: string;
  account_id: string;
  thread_id: string;
  message_id: string | null;
  text: string;
  created_at: number;
  /** Joined from the source thread; null once that thread is gone. */
  subject: string | null;
}

export async function getClips(): Promise<DbClip[]> {
  const db = await getDb();
  return db.select<DbClip[]>(
    `SELECT c.*, COALESCE(x.subject_override, t.subject) AS subject FROM clips c
     LEFT JOIN threads t ON t.account_id = c.account_id AND t.id = c.thread_id
     LEFT JOIN thread_extras x ON x.account_id = c.account_id AND x.thread_id = c.thread_id
     ORDER BY c.created_at DESC`,
  );
}

export async function addClip(accountId: string, threadId: string, messageId: string | null, text: string): Promise<void> {
  const db = await getDb();
  await db.execute(
    "INSERT INTO clips (id, account_id, thread_id, message_id, text) VALUES ($1, $2, $3, $4, $5)",
    [crypto.randomUUID(), accountId, threadId, messageId, text],
  );
}

export async function deleteClip(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM clips WHERE id = $1", [id]);
}
