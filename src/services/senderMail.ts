import { getDb } from "./db/connection";
import { getAllAccounts } from "./db/accounts";
import { getGmailClient } from "./gmail/tokenManager";
import { archiveThread, markThreadRead, trashThread } from "./emailActions";
import { useThreadStore } from "@/stores/threadStore";

export type SenderAction = "markRead" | "archive" | "trash";

export interface SenderThread {
  id: string;
  accountId: string;
  subject: string | null;
  snippet: string | null;
  lastMessageAt: number;
  isRead: boolean;
  inInbox: boolean;
  inTrash: boolean;
}

/** Hard stop for one sweep, so a typo'd address can't walk an entire mailbox. */
const SERVER_CAP = 5000;
const CONCURRENCY = 4;

/** Threads on this device with at least one message from the address, newest first. */
export async function getLocalThreadsFromSender(email: string): Promise<SenderThread[]> {
  const db = await getDb();
  const rows = await db.select<
    { id: string; account_id: string; subject: string | null; snippet: string | null; last_message_at: number | null; is_read: number; labels: string | null }[]
  >(
    `SELECT t.id, t.account_id, t.subject, t.snippet, t.last_message_at, t.is_read,
       (SELECT GROUP_CONCAT(tl.label_id) FROM thread_labels tl WHERE tl.account_id = t.account_id AND tl.thread_id = t.id) AS labels
     FROM threads t
     WHERE EXISTS (SELECT 1 FROM messages m WHERE m.account_id = t.account_id AND m.thread_id = t.id AND LOWER(m.from_address) = LOWER($1))
     ORDER BY t.last_message_at DESC`,
    [email],
  );
  return rows.map((r) => {
    const labels = r.labels ? r.labels.split(",") : [];
    return {
      id: r.id,
      accountId: r.account_id,
      subject: r.subject,
      snippet: r.snippet,
      lastMessageAt: r.last_message_at ?? 0,
      isRead: r.is_read === 1,
      inInbox: labels.includes("INBOX"),
      inTrash: labels.includes("TRASH"),
    };
  });
}

// Each action only needs the threads it would change, which keeps the server sweep small.
const SERVER_QUERY: Record<SenderAction, string> = {
  markRead: "is:unread",
  archive: "in:inbox",
  trash: "",
};

const needsAction = (t: SenderThread, action: SenderAction) =>
  action === "markRead" ? !t.isRead : action === "archive" ? t.inInbox : !t.inTrash;

/** Thread ids in a Gmail mailbox from the address, including mail older than what is synced here. */
async function listServerThreadIds(accountId: string, email: string, action: SenderAction): Promise<string[]> {
  const client = await getGmailClient(accountId);
  const q = `from:${email} ${SERVER_QUERY[action]}`.trim();
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const page = await client.listThreads({ q, maxResults: 500, pageToken });
    for (const t of page.threads ?? []) ids.push(t.id);
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < SERVER_CAP);
  return ids;
}

export interface SenderActionResult {
  done: number;
  failed: number;
  /** Accounts whose server could not be searched; only mail synced here was handled for them. */
  localOnlyAccounts: string[];
}

/**
 * Apply an action to every thread from a sender, in every account. Gmail
 * accounts are searched on the server so mail older than the sync window is
 * included; other accounts cover what is synced locally.
 */
export async function actOnSender(
  email: string,
  action: SenderAction,
  onProgress?: (done: number, total: number) => void,
): Promise<SenderActionResult> {
  const local = await getLocalThreadsFromSender(email);
  const localKeys = new Set(local.map((t) => `${t.accountId}\u0000${t.id}`));
  const accounts = (await getAllAccounts()).filter((a) => a.is_active && a.provider !== "caldav");
  const localOnlyAccounts: string[] = [];

  const jobs: { accountId: string; id: string; isLocal: boolean }[] = local
    .filter((t) => needsAction(t, action))
    .map((t) => ({ accountId: t.accountId, id: t.id, isLocal: true }));

  for (const account of accounts) {
    if (account.provider !== "gmail_api") {
      localOnlyAccounts.push(account.email);
      continue;
    }
    try {
      for (const id of await listServerThreadIds(account.id, email, action)) {
        if (!localKeys.has(`${account.id}\u0000${id}`)) jobs.push({ accountId: account.id, id, isLocal: false });
      }
    } catch {
      localOnlyAccounts.push(account.email);
    }
  }

  if (action !== "markRead") {
    useThreadStore.getState().removeThreads(jobs.filter((j) => j.isLocal).map((j) => j.id));
  }

  let done = 0;
  let failed = 0;
  let next = 0;
  const run = async (job: (typeof jobs)[number]) => {
    if (job.isLocal) {
      const result =
        action === "markRead"
          ? await markThreadRead(job.accountId, job.id, [], true)
          : action === "archive"
            ? await archiveThread(job.accountId, job.id, [])
            : await trashThread(job.accountId, job.id, []);
      if (!result.success) throw new Error(result.error);
      return;
    }
    // Not synced to this device: change it on the server directly.
    const client = await getGmailClient(job.accountId);
    if (action === "markRead") await client.modifyThread(job.id, undefined, ["UNREAD"]);
    else if (action === "archive") await client.modifyThread(job.id, undefined, ["INBOX"]);
    else await client.modifyThread(job.id, ["TRASH"], ["INBOX"]);
  };
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++]!;
      try {
        await run(job);
      } catch {
        failed++;
      }
      onProgress?.(++done, jobs.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));
  window.dispatchEvent(new Event("velo-sync-done"));
  return { done: jobs.length - failed, failed, localOnlyAccounts };
}

export interface SenderUnsubscribe {
  account: string;
  /** http_post and mailto are done; needs_browser means only a web page can do it; none means no unsubscribe header. */
  method: "http_post" | "mailto" | "needs_browser" | "none";
  success: boolean;
}

/**
 * Unsubscribe from a sender in every account that has mail from them, using
 * the newest message that carries a List-Unsubscribe header. Never opens a browser.
 */
export async function unsubscribeSender(email: string): Promise<SenderUnsubscribe[]> {
  const db = await getDb();
  const rows = await db.select<
    { account_id: string; thread_id: string; from_name: string | null; list_unsubscribe: string; list_unsubscribe_post: string | null }[]
  >(
    `SELECT m.account_id, m.thread_id, m.from_name, m.list_unsubscribe, m.list_unsubscribe_post
     FROM messages m
     WHERE LOWER(m.from_address) = LOWER($1) AND m.list_unsubscribe IS NOT NULL AND m.list_unsubscribe != ''
       AND m.date = (SELECT MAX(m2.date) FROM messages m2
                     WHERE m2.account_id = m.account_id AND LOWER(m2.from_address) = LOWER($1)
                       AND m2.list_unsubscribe IS NOT NULL AND m2.list_unsubscribe != '')
     GROUP BY m.account_id`,
    [email],
  );
  const accounts = new Map((await getAllAccounts()).map((a) => [a.id, a.email]));
  if (rows.length === 0) return [{ account: "all", method: "none", success: false }];

  const { executeUnsubscribe } = await import("./unsubscribe/unsubscribeManager");
  const out: SenderUnsubscribe[] = [];
  for (const r of rows) {
    const result = await executeUnsubscribe(
      r.account_id,
      r.thread_id,
      email,
      r.from_name,
      r.list_unsubscribe,
      r.list_unsubscribe_post,
      false,
    );
    out.push({
      account: accounts.get(r.account_id) ?? r.account_id,
      method: result.success ? (result.method as "http_post" | "mailto") : "needs_browser",
      success: result.success,
    });
  }
  return out;
}

export function openSenderMail(email: string, name?: string | null): void {
  window.dispatchEvent(new CustomEvent("velo-sender-mail", { detail: { email, name: name ?? null } }));
}
