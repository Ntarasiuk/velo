import { getDb } from "./connection";

export type Pile = "reply_later" | "set_aside";

export interface DbThreadExtras {
  account_id: string;
  thread_id: string;
  subject_override: string | null;
  sticky_note: string | null;
  notify: number;
  pile: Pile | null;
  pile_at: number | null;
  stage_id: string | null;
  merged_into: string | null;
}

const COLUMNS = ["subject_override", "sticky_note", "notify", "pile", "pile_at", "stage_id", "merged_into"] as const;
export type ExtrasPatch = Partial<Pick<DbThreadExtras, (typeof COLUMNS)[number]>>;

export const extrasKey = (accountId: string, threadId: string) => `${accountId}\u0000${threadId}`;

/** Every extras row. Only threads someone touched have one, so the table stays small. */
export async function getAllThreadExtras(): Promise<Map<string, DbThreadExtras>> {
  const db = await getDb();
  const rows = await db.select<DbThreadExtras[]>("SELECT * FROM thread_extras");
  return new Map(rows.map((r) => [extrasKey(r.account_id, r.thread_id), r]));
}

export async function getThreadExtras(accountId: string, threadId: string): Promise<DbThreadExtras | null> {
  const db = await getDb();
  const rows = await db.select<DbThreadExtras[]>(
    "SELECT * FROM thread_extras WHERE account_id = $1 AND thread_id = $2",
    [accountId, threadId],
  );
  return rows[0] ?? null;
}

export async function patchThreadExtras(accountId: string, threadId: string, patch: ExtrasPatch): Promise<void> {
  const cols = COLUMNS.filter((c) => c in patch);
  if (cols.length === 0) return;
  const db = await getDb();
  const values = cols.map((c) => patch[c] ?? null);
  await db.execute(
    `INSERT INTO thread_extras (account_id, thread_id, ${cols.join(", ")})
     VALUES ($1, $2, ${cols.map((_, i) => `$${i + 3}`).join(", ")})
     ON CONFLICT(account_id, thread_id) DO UPDATE SET ${cols.map((c, i) => `${c} = $${i + 3}`).join(", ")}`,
    [accountId, threadId, ...values],
  );
}

export async function getPileRefs(pile: Pile, accountId: string | null): Promise<{ account_id: string; thread_id: string }[]> {
  const db = await getDb();
  return db.select(
    `SELECT account_id, thread_id FROM thread_extras
     WHERE pile = $1 AND ($2 IS NULL OR account_id = $2) ORDER BY pile_at ASC`,
    [pile, accountId],
  );
}

export async function getPileCounts(): Promise<Record<Pile, number>> {
  const db = await getDb();
  const rows = await db.select<{ pile: Pile; n: number }[]>(
    "SELECT pile, COUNT(*) AS n FROM thread_extras WHERE pile IS NOT NULL GROUP BY pile",
  );
  const out: Record<Pile, number> = { reply_later: 0, set_aside: 0 };
  for (const r of rows) out[r.pile] = r.n;
  return out;
}

/** Threads merged into this one. */
export async function getMergedChildIds(accountId: string, parentId: string): Promise<string[]> {
  const db = await getDb();
  const rows = await db.select<{ thread_id: string }[]>(
    "SELECT thread_id FROM thread_extras WHERE account_id = $1 AND merged_into = $2",
    [accountId, parentId],
  );
  return rows.map((r) => r.thread_id);
}

export async function shouldNotifyThread(accountId: string, threadId: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db.select<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM thread_extras
     WHERE account_id = $1 AND notify = 1 AND (thread_id = $2 OR thread_id =
       (SELECT merged_into FROM thread_extras WHERE account_id = $1 AND thread_id = $2))`,
    [accountId, threadId],
  );
  return (rows[0]?.n ?? 0) > 0;
}
