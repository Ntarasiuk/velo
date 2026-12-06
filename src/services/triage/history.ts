import { getDb } from "@/services/db/connection";

/** What the user has done with a sender's other mail. Counts are conversations, not messages. */
export interface SenderHistory {
  threads: number;
  replied: number;
  trashed: number;
  starred: number;
  opened: number;
  clicked: number;
  unsubscribed: boolean;
  corrections: { needs_you: number; can_wait: number; noise: number };
}

export const EMPTY_HISTORY: SenderHistory = {
  threads: 0, replied: 0, trashed: 0, starred: 0, opened: 0, clicked: 0, unsubscribed: false,
  corrections: { needs_you: 0, can_wait: 0, noise: 0 },
};

type Row = { s: string; a: string; t: string };

const ME = "SELECT LOWER(email) FROM accounts UNION SELECT LOWER(email) FROM send_as_aliases";

/**
 * History per sender, leaving out the thread being decided so a thread's own outcome
 * never counts as evidence about itself. Keys are lowercased addresses.
 */
export async function getSenderHistories(
  targets: { sender: string; accountId: string; threadId: string }[],
): Promise<Map<string, SenderHistory>> {
  const senders = [...new Set(targets.map((t) => t.sender.toLowerCase()).filter(Boolean))];
  const out = new Map<string, SenderHistory>();
  if (senders.length === 0) return out;
  const db = await getDb();
  const marks = senders.map((_, i) => `$${i + 1}`).join(", ");

  const [threads, replied, labelled, events, clicks] = await Promise.all([
    db.select<Row[]>(`SELECT DISTINCT LOWER(from_address) AS s, account_id AS a, thread_id AS t FROM messages WHERE LOWER(from_address) IN (${marks})`, senders),
    db.select<Row[]>(
      `SELECT DISTINCT LOWER(m.from_address) AS s, m.account_id AS a, m.thread_id AS t FROM messages m
       JOIN messages r ON r.account_id = m.account_id AND r.thread_id = m.thread_id AND r.date > m.date
       WHERE LOWER(m.from_address) IN (${marks}) AND LOWER(r.from_address) IN (${ME})`,
      senders,
    ),
    db.select<(Row & { label_id: string })[]>(
      `SELECT DISTINCT LOWER(m.from_address) AS s, m.account_id AS a, m.thread_id AS t, l.label_id FROM messages m
       JOIN thread_labels l ON l.account_id = m.account_id AND l.thread_id = m.thread_id AND l.label_id IN ('TRASH', 'SPAM', 'STARRED')
       WHERE LOWER(m.from_address) IN (${marks})`,
      senders,
    ),
    db.select<(Row & { kind: string; value: string | null })[]>(
      `SELECT sender_address AS s, account_id AS a, thread_id AS t, kind, value FROM interaction_events
       WHERE actor = 'user' AND sender_address IN (${marks})
         AND kind IN ('open', 'trash', 'spam', 'unsubscribe', 'star', 'reply', 'triage_correct')`,
      senders,
    ),
    db.select<Row[]>(`SELECT DISTINCT sender_address AS s, account_id AS a, thread_id AS t FROM link_clicks WHERE sender_address IN (${marks})`, senders),
  ]);
  // A Trash/Spam/Starred label put there by a rule, the agent or triage itself is not the user's verdict.
  const machine = await db.select<{ a: string; t: string; kind: string }[]>(
    `SELECT DISTINCT account_id AS a, thread_id AS t, kind FROM interaction_events
     WHERE actor <> 'user' AND sender_address IN (${marks}) AND kind IN ('trash', 'spam', 'star')
     EXCEPT SELECT DISTINCT account_id, thread_id, kind FROM interaction_events
     WHERE actor = 'user' AND sender_address IN (${marks}) AND kind IN ('trash', 'spam', 'star')`,
    senders,
  );
  const byMachine = new Set(machine.map((m) => `${m.a}\u0000${m.t}\u0000${m.kind === "star" ? "STARRED" : "TRASH"}`));
  const userLabelled = labelled.filter((r) => {
    const kind = r.label_id === "STARRED" ? "STARRED" : "TRASH";
    return !byMachine.has(`${r.a}\u0000${r.t}\u0000${kind}`);
  });

  for (const target of targets) {
    const sender = target.sender.toLowerCase();
    const other = (r: Row) => r.s === sender && !(r.a === target.accountId && r.t === target.threadId);
    const count = (rows: Row[], extra: (r: Row) => boolean = () => true) =>
      new Set(rows.filter((r) => other(r) && extra(r)).map((r) => `${r.a}\u0000${r.t}`)).size;
    const ev = events.filter(other);
    const kinds = (k: string[]) => new Set(ev.filter((e) => k.includes(e.kind)).map((e) => `${e.a}\u0000${e.t}`)).size;
    const corrections = { needs_you: 0, can_wait: 0, noise: 0 };
    for (const e of ev) {
      if (e.kind !== "triage_correct" || !e.value) continue;
      try {
        const to = (JSON.parse(e.value) as { to?: keyof typeof corrections }).to;
        if (to && to in corrections) corrections[to]++;
      } catch {
        // ignore malformed rows
      }
    }
    const key = `${target.accountId}\u0000${target.threadId}\u0000${sender}`;
    out.set(key, {
      threads: count(threads),
      replied: Math.max(count(replied), kinds(["reply"])),
      trashed: Math.max(count(userLabelled as Row[], (r) => (r as Row & { label_id: string }).label_id !== "STARRED"), kinds(["trash", "spam"])),
      starred: Math.max(count(userLabelled as Row[], (r) => (r as Row & { label_id: string }).label_id === "STARRED"), kinds(["star"])),
      opened: kinds(["open"]),
      clicked: count(clicks),
      unsubscribed: ev.some((e) => e.kind === "unsubscribe"),
      corrections,
    });
  }
  return out;
}

export const historyKey = (accountId: string, threadId: string, sender: string) =>
  `${accountId}\u0000${threadId}\u0000${sender.toLowerCase()}`;

/** One line the model reads alongside the email. */
export function describeHistory(h: SenderHistory): string {
  if (h.threads === 0) return "This sender has not written to the recipient before.";
  const parts = [`${h.threads} earlier conversation${h.threads === 1 ? "" : "s"} with this sender`];
  parts.push(`the recipient replied in ${h.replied}`);
  if (h.trashed) parts.push(`deleted ${h.trashed}`);
  if (h.starred) parts.push(`starred ${h.starred}`);
  if (h.unsubscribed) parts.push("and unsubscribed from them");
  return parts.join(", ") + ".";
}
