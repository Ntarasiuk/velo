import { getDb } from "./connection";

export interface LinkClick {
  accountId: string | null;
  threadId: string | null;
  messageId: string | null;
  senderAddress: string | null;
  url: string;
  linkText: string | null;
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
}

/** Stored on this machine only; nothing reads it back to a server. */
export async function addLinkClick(click: LinkClick): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO link_clicks (id, account_id, thread_id, message_id, sender_address, url, host, link_text, clicked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      crypto.randomUUID(),
      click.accountId,
      click.threadId,
      click.messageId,
      click.senderAddress?.toLowerCase() ?? null,
      click.url,
      hostOf(click.url),
      click.linkText?.trim().slice(0, 200) || null,
      Date.now(),
    ],
  );
}
