import { getDb } from "./connection";

export type Tier = "needs_you" | "can_wait" | "noise";
export type TriageAction = "reply_later" | "star" | "label" | "set_aside" | "archive" | "mark_read";

export interface ActionRef {
  action: TriageAction;
  /** For "label". */
  labelId?: string;
}

export interface DbDecision {
  account_id: string;
  thread_id: string;
  message_id: string | null;
  decided_at: number;
  source: string;
  tier: Tier;
  tier_override: Tier | null;
  needs_p: number | null;
  noise_p: number | null;
  reply_p: number | null;
  important_p: number | null;
  reference_p: number | null;
  label_id: string | null;
  label_p: number | null;
  reason: string | null;
  suggestions: string | null;
  applied: string | null;
  dismissed: number;
  /** The model's answers before history was weighed in (JSON of ModelAnswers). */
  model_answers: string | null;
}

export interface Decision extends Omit<DbDecision, "suggestions" | "applied"> {
  suggestions: ActionRef[];
  applied: ActionRef[];
}

const parse = (json: string | null): ActionRef[] => {
  try {
    return json ? (JSON.parse(json) as ActionRef[]) : [];
  } catch {
    return [];
  }
};

export const effectiveTier = (d: Pick<DbDecision, "tier" | "tier_override">): Tier => d.tier_override ?? d.tier;

export async function getDecision(accountId: string, threadId: string): Promise<Decision | null> {
  const db = await getDb();
  const rows = await db.select<DbDecision[]>(
    "SELECT * FROM thread_decisions WHERE account_id = $1 AND thread_id = $2",
    [accountId, threadId],
  );
  const row = rows[0];
  return row ? { ...row, suggestions: parse(row.suggestions), applied: parse(row.applied) } : null;
}

/** `keepExisting`: only store when the thread has no decision yet (training must not overwrite live ones). */
export async function saveDecision(d: Decision, opts: { keepExisting?: boolean } = {}): Promise<void> {
  const db = await getDb();
  if (opts.keepExisting) {
    await db.execute(
      `INSERT INTO thread_decisions (account_id, thread_id, message_id, decided_at, source, tier, needs_p, noise_p, reply_p,
         important_p, reference_p, label_id, label_p, reason, suggestions, applied, dismissed, model_answers)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
       ON CONFLICT(account_id, thread_id) DO NOTHING`,
      [
        d.account_id, d.thread_id, d.message_id, d.decided_at, d.source, d.tier, d.needs_p, d.noise_p, d.reply_p,
        d.important_p, d.reference_p, d.label_id, d.label_p, d.reason, JSON.stringify(d.suggestions), JSON.stringify(d.applied),
        d.dismissed, d.model_answers,
      ],
    );
    return;
  }
  // A correction the user made survives a new decision about the same thread.
  await db.execute(
    `INSERT INTO thread_decisions (account_id, thread_id, message_id, decided_at, source, tier, needs_p, noise_p, reply_p,
       important_p, reference_p, label_id, label_p, reason, suggestions, applied, dismissed, model_answers)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     ON CONFLICT(account_id, thread_id) DO UPDATE SET message_id = excluded.message_id, decided_at = excluded.decided_at,
       source = excluded.source, tier = excluded.tier, needs_p = excluded.needs_p, noise_p = excluded.noise_p,
       reply_p = excluded.reply_p, important_p = excluded.important_p, reference_p = excluded.reference_p,
       label_id = excluded.label_id, label_p = excluded.label_p, reason = excluded.reason,
       suggestions = excluded.suggestions, applied = excluded.applied, dismissed = excluded.dismissed,
       model_answers = excluded.model_answers`,
    [
      d.account_id, d.thread_id, d.message_id, d.decided_at, d.source, d.tier, d.needs_p, d.noise_p, d.reply_p,
      d.important_p, d.reference_p, d.label_id, d.label_p, d.reason, JSON.stringify(d.suggestions), JSON.stringify(d.applied),
      d.dismissed, d.model_answers,
    ],
  );
}

export async function updateDecision(
  accountId: string,
  threadId: string,
  patch: Partial<{ tier_override: Tier | null; suggestions: ActionRef[]; applied: ActionRef[]; dismissed: number }>,
): Promise<void> {
  const db = await getDb();
  const sets: string[] = [];
  const values: unknown[] = [accountId, threadId];
  for (const [key, value] of Object.entries(patch)) {
    values.push(key === "suggestions" || key === "applied" ? JSON.stringify(value) : value);
    sets.push(`${key} = $${values.length}`);
  }
  if (sets.length === 0) return;
  await db.execute(`UPDATE thread_decisions SET ${sets.join(", ")} WHERE account_id = $1 AND thread_id = $2`, values);
}

/** Inbox threads the model says need the user, newest first. */
export async function getNeedsYouRefs(accountId: string | null): Promise<{ account_id: string; thread_id: string }[]> {
  const db = await getDb();
  return db.select(
    `SELECT d.account_id, d.thread_id FROM thread_decisions d
     JOIN threads t ON t.account_id = d.account_id AND t.id = d.thread_id
     WHERE COALESCE(d.tier_override, d.tier) = 'needs_you' AND d.dismissed = 0
       AND ($1 IS NULL OR d.account_id = $1)
       AND EXISTS (SELECT 1 FROM thread_labels l WHERE l.account_id = d.account_id AND l.thread_id = d.thread_id AND l.label_id = 'INBOX')
     ORDER BY t.last_message_at DESC`,
    [accountId],
  );
}

export async function countNeedsYou(): Promise<number> {
  return (await getNeedsYouRefs(null)).length;
}

export interface PendingThread {
  account_id: string;
  thread_id: string;
  message_id: string;
  last_message_at: number;
}

/**
 * Inbox threads since `since` (ms) whose newest message from someone else has no decision yet.
 * Threads the user has written last are left out: the ball is in the other court.
 */
/** Triage actions the user undid or dismissed on this thread: never apply or suggest them again. */
export async function getRefusedActions(accountId: string, threadId: string): Promise<Set<string>> {
  const db = await getDb();
  const rows = await db.select<{ value: string | null }[]>(
    `SELECT value FROM interaction_events WHERE account_id = $1 AND thread_id = $2 AND actor = 'user'
       AND kind IN ('triage_undo', 'triage_dismiss')`,
    [accountId, threadId],
  );
  const out = new Set<string>();
  for (const r of rows) {
    try {
      const action = (JSON.parse(r.value ?? "{}") as { action?: string }).action;
      if (action) out.add(action);
    } catch {
      // ignore malformed rows
    }
  }
  return out;
}

export async function getUndecidedInboxThreads(since: number, limit: number): Promise<PendingThread[]> {
  const db = await getDb();
  return db.select(
    `WITH me AS (SELECT LOWER(email) AS e FROM accounts UNION SELECT LOWER(email) FROM send_as_aliases),
     latest AS (
       SELECT t.account_id, t.id AS thread_id, t.last_message_at,
         (SELECT m.id FROM messages m WHERE m.account_id = t.account_id AND m.thread_id = t.id
            AND LOWER(COALESCE(m.from_address, '')) NOT IN (SELECT e FROM me) ORDER BY m.date DESC LIMIT 1) AS message_id,
         (SELECT LOWER(COALESCE(m.from_address, '')) IN (SELECT e FROM me) FROM messages m
            WHERE m.account_id = t.account_id AND m.thread_id = t.id ORDER BY m.date DESC LIMIT 1) AS mine_last
       FROM threads t
       JOIN thread_labels l ON l.account_id = t.account_id AND l.thread_id = t.id AND l.label_id = 'INBOX'
       WHERE t.last_message_at >= $1
     )
     SELECT x.account_id, x.thread_id, x.message_id, x.last_message_at FROM latest x
     LEFT JOIN thread_decisions d ON d.account_id = x.account_id AND d.thread_id = x.thread_id
     WHERE x.message_id IS NOT NULL AND COALESCE(x.mine_last, 0) = 0
       AND (d.thread_id IS NULL OR d.message_id IS NOT x.message_id OR d.source = 'training')
     ORDER BY x.last_message_at DESC LIMIT $2`,
    [since, limit],
  );
}
