import { getDb } from "./connection";

export interface DbThreadNote {
  id: string;
  account_id: string;
  thread_id: string;
  body: string;
  created_at: number;
}

export async function getThreadNotes(accountId: string, threadId: string): Promise<DbThreadNote[]> {
  const db = await getDb();
  return db.select<DbThreadNote[]>(
    "SELECT * FROM thread_notes WHERE account_id = $1 AND thread_id = $2 ORDER BY created_at ASC",
    [accountId, threadId],
  );
}

export async function addThreadNote(accountId: string, threadId: string, body: string): Promise<DbThreadNote> {
  const db = await getDb();
  const note: DbThreadNote = {
    id: crypto.randomUUID(),
    account_id: accountId,
    thread_id: threadId,
    body,
    created_at: Math.floor(Date.now() / 1000),
  };
  await db.execute(
    "INSERT INTO thread_notes (id, account_id, thread_id, body, created_at) VALUES ($1, $2, $3, $4, $5)",
    [note.id, accountId, threadId, body, note.created_at],
  );
  return note;
}

export async function deleteThreadNote(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM thread_notes WHERE id = $1", [id]);
}
