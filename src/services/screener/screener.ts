import { getDb } from "../db/connection";
import { runAs } from "@/services/signals";
import { getSetting, setSetting } from "../db/settings";
import {
  OWN_ADDRESSES,
  getInboxThreadRefsFromSender,
  getSenderRule,
  setSenderRule,
  type SenderDestination,
} from "../db/senderRules";
import { archiveThread } from "../emailActions";
import { isScreenerEnabled, cacheScreenerEnabled } from "./state";

export { isScreenerEnabled };

/**
 * The Screener: the first mail from a new sender waits for a yes or no.
 * It is a local decision list. Held mail is hidden from the inbox here but
 * stays in the mailbox's inbox; only screened-out mail is archived.
 */

export const EXTRAS_CHANGED = "velo-extras-changed";
const notifyChanged = () => window.dispatchEvent(new Event(EXTRAS_CHANGED));

export async function setScreenerEnabled(enabled: boolean): Promise<void> {
  const db = await getDb();
  if (enabled) {
    // Everyone who has already written is let in; only new senders get screened.
    await db.execute(
      `INSERT OR IGNORE INTO sender_rules (email, decision)
       SELECT DISTINCT LOWER(from_address), 'in' FROM messages
       WHERE from_address IS NOT NULL AND from_address <> ''`,
    );
  } else {
    // Undecided senders go back to the inbox; decisions, routing and bundles are kept.
    await db.execute("DELETE FROM sender_rules WHERE decision = 'pending'");
    // Rows the Screener created by itself (never decided, no routing) are only bookkeeping.
    await db.execute(
      "DELETE FROM sender_rules WHERE decision = 'in' AND decided_at IS NULL AND destination IS NULL AND bundle = 0",
    );
  }
  await setSetting("screener_enabled", enabled ? "true" : "false");
  cacheScreenerEnabled(enabled);
  notifyChanged();
}

export async function getSpeakeasyCode(): Promise<string> {
  return (await getSetting("speakeasy_code")) ?? "";
}

export async function setSpeakeasyCode(code: string): Promise<void> {
  await setSetting("speakeasy_code", code.trim());
}

/** A short code that is easy to say and type. */
export function generateSpeakeasyCode(): string {
  const words = ["amber", "birch", "cedar", "delta", "ember", "fjord", "grove", "harbor", "iris", "juniper", "kelp", "lumen"];
  const pick = () => words[Math.floor(Math.random() * words.length)]!;
  return `${pick()}-${pick()}-${Math.floor(100 + Math.random() * 900)}`;
}

/** True when the user has written to this address, so it never needs screening. */
async function hasWrittenTo(email: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db.select<{ n: number }[]>(
    `SELECT EXISTS (SELECT 1 FROM messages s
       WHERE LOWER(s.from_address) IN ${OWN_ADDRESSES}
         AND (INSTR(LOWER(COALESCE(s.to_addresses, '')), $1) > 0
           OR INSTR(LOWER(COALESCE(s.cc_addresses, '')), $1) > 0)) AS n`,
    [email],
  );
  return rows[0]?.n === 1;
}

/** messages.rowid up to which senders have been screened, so each sync only reads new mail. */
const SCREENED_THROUGH = "screener_screened_through_rowid";

/**
 * Give every sender seen since the last sync a rule: let in if the user has
 * written to them or the mail carries the speakeasy code, otherwise pending.
 */
export async function screenNewSenders(): Promise<void> {
  if (!(await isScreenerEnabled())) return;
  const db = await getDb();
  const code = (await getSpeakeasyCode()).toLowerCase();
  const after = Number((await getSetting(SCREENED_THROUGH)) ?? 0) || 0;
  const [top] = await db.select<{ max: number | null }[]>("SELECT MAX(rowid) AS max FROM messages");
  const through = top?.max ?? 0;
  if (through > after) {
    const fresh = await db.select<{ email: string; has_code: number }[]>(
      `SELECT LOWER(m.from_address) AS email,
         MAX($1 <> '' AND INSTR(LOWER(COALESCE(m.subject, '')), $1) > 0) AS has_code
       FROM messages m
       WHERE m.rowid > $2 AND m.rowid <= $3
         AND m.from_address IS NOT NULL AND m.from_address <> ''
         AND LOWER(m.from_address) NOT IN (SELECT email FROM sender_rules)
         AND LOWER(m.from_address) NOT IN ${OWN_ADDRESSES}
       GROUP BY LOWER(m.from_address)`,
      [code, after, through],
    );
    for (const sender of fresh) {
      const letIn = sender.has_code === 1 || (await hasWrittenTo(sender.email));
      await db.execute("INSERT OR IGNORE INTO sender_rules (email, decision) VALUES ($1, $2)", [
        sender.email,
        letIn ? "in" : "pending",
      ]);
    }
    await setSetting(SCREENED_THROUGH, String(through));
  }
  // A code that arrives after the first mail still gets a waiting sender in.
  if (code) {
    await db.execute(
      `UPDATE sender_rules SET decision = 'in' WHERE decision = 'pending' AND email IN (
         SELECT LOWER(from_address) FROM messages WHERE INSTR(LOWER(COALESCE(subject, '')), $1) > 0)`,
      [code],
    );
  }
}

/** Archive inbox threads whose only outside senders were screened out. */
async function archiveScreenedOut(): Promise<void> {
  const db = await getDb();
  const rows = await db.select<{ account_id: string; id: string }[]>(
    `SELECT t.account_id, t.id FROM threads t
     JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id AND tl.label_id = 'INBOX'
     WHERE EXISTS (SELECT 1 FROM messages m JOIN sender_rules sr ON sr.email = LOWER(m.from_address)
                   WHERE m.account_id = t.account_id AND m.thread_id = t.id AND sr.decision = 'out')
       AND NOT EXISTS (SELECT 1 FROM messages m LEFT JOIN sender_rules sr ON sr.email = LOWER(m.from_address)
                   WHERE m.account_id = t.account_id AND m.thread_id = t.id
                     AND COALESCE(sr.decision, 'in') <> 'out'
                     AND LOWER(COALESCE(m.from_address, '')) NOT IN ${OWN_ADDRESSES})
     LIMIT 200`,
  );
  for (const r of rows) await runAs("auto", () => archiveThread(r.account_id, r.id, [])).catch(() => {});
}

/** Put inbox threads into the category their sender delivers to, unless set by hand. */
async function applyDestinations(): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO thread_categories (account_id, thread_id, category, is_manual)
     SELECT t.account_id, t.id, MAX(sr.destination), 0 FROM threads t
     JOIN thread_labels tl ON tl.account_id = t.account_id AND tl.thread_id = t.id AND tl.label_id = 'INBOX'
     JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.id
     JOIN sender_rules sr ON sr.email = LOWER(m.from_address) AND sr.destination IS NOT NULL
     WHERE true -- SQLite needs a WHERE here to tell the upsert's ON from a join's
     GROUP BY t.account_id, t.id
     ON CONFLICT(account_id, thread_id) DO UPDATE SET category = excluded.category
       WHERE thread_categories.is_manual = 0 AND thread_categories.category <> excluded.category`,
  );
}

let running: Promise<void> | null = null;

/** Run after each sync, before the lists reload. Never throws. */
export function runSenderRules(): Promise<void> {
  running ??= (async () => {
    try {
      await screenNewSenders();
      await applyDestinations();
      if (await isScreenerEnabled()) await archiveScreenedOut();
    } catch (err) {
      console.error("Sender rules failed:", err);
    } finally {
      running = null;
      notifyChanged();
    }
  })();
  return running;
}

/** Let a sender in, optionally routing their mail somewhere other than the inbox. */
export async function screenIn(email: string, destination: SenderDestination | null = null): Promise<void> {
  await setSenderRule(email, { decision: "in", destination });
  await applyDestinations();
  notifyChanged();
  window.dispatchEvent(new Event("velo-sync-done"));
}

/** Screen a sender out: their inbox mail is archived now and on every later sync. */
export async function screenOut(email: string): Promise<void> {
  await setSenderRule(email, { decision: "out" });
  const refs = await getInboxThreadRefsFromSender(email);
  for (const r of refs) await runAs("auto", () => archiveThread(r.account_id, r.thread_id, [])).catch(() => {});
  notifyChanged();
  window.dispatchEvent(new Event("velo-sync-done"));
}

export async function setSenderDestination(email: string, destination: SenderDestination | null): Promise<void> {
  await setSenderRule(email, { destination });
  await applyDestinations();
  window.dispatchEvent(new Event("velo-sync-done"));
}

/** Whether new mail from this address may raise a notification. */
export async function senderMayNotify(email: string | undefined): Promise<boolean> {
  if (!email || !(await isScreenerEnabled())) return true;
  const rule = await getSenderRule(email);
  if (rule) return rule.decision === "in";
  // No rule yet: this sync brought their first mail. Only people the user has written to notify.
  return hasWrittenTo(email.toLowerCase());
}
