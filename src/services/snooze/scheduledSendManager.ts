import {
  claimScheduledEmail,
  getPendingScheduledEmails,
  updateScheduledEmailStatus,
} from "../db/scheduledEmails";
import { getReplyHeaders } from "../db/messages";
import { splitAddresses } from "@/utils/replyRecipients";
import { getGmailClient } from "../gmail/tokenManager";
import { buildRawEmail, type EmailAttachment } from "@/utils/emailBuilder";
import { getAccount } from "../db/accounts";
import { createBackgroundChecker } from "../backgroundCheckers";

/**
 * Check for scheduled emails that are ready to be sent.
 */
let running: Promise<void> | null = null;

function checkScheduledEmails(): Promise<void> {
  if (!running) running = sendDue().finally(() => { running = null; });
  return running;
}

async function sendDue(): Promise<void> {
  const pending = await getPendingScheduledEmails();

  for (const email of pending) {
    try {
      const account = await getAccount(email.account_id);
      if (!account) {
        await updateScheduledEmailStatus(email.id, "failed");
        continue;
      }

      // Claim it before sending; another run may already have
      if (!(await claimScheduledEmail(email.id))) continue;

      const client = await getGmailClient(email.account_id);

      // Parse attachments from JSON if present
      let attachments: EmailAttachment[] | undefined;
      if (email.attachment_paths) {
        try {
          attachments = JSON.parse(email.attachment_paths) as EmailAttachment[];
        } catch {
          console.warn(`Failed to parse attachment_paths for scheduled email ${email.id}`);
        }
      }

      const replyHeaders = await getReplyHeaders(email.account_id, email.reply_to_message_id);
      const raw = buildRawEmail({
        from: account.email,
        to: splitAddresses(email.to_addresses),
        cc: email.cc_addresses ? splitAddresses(email.cc_addresses) : undefined,
        bcc: email.bcc_addresses ? splitAddresses(email.bcc_addresses) : undefined,
        inReplyTo: replyHeaders.inReplyTo,
        references: replyHeaders.references,
        subject: email.subject ?? "",
        htmlBody: email.body_html,
        threadId: email.thread_id ?? undefined,
        attachments,
      });

      await client.sendMessage(raw, email.thread_id ?? undefined);
      await updateScheduledEmailStatus(email.id, "sent");
    } catch (err) {
      console.error(`Failed to send scheduled email ${email.id}:`, err);
      // Distinguish transient vs permanent errors
      const message = err instanceof Error ? err.message : String(err);
      const isTransient = message.includes("5") && /\b5\d{2}\b/.test(message)
        || message.toLowerCase().includes("network")
        || message.toLowerCase().includes("timeout")
        || message.toLowerCase().includes("econnrefused");
      // Revert to pending for transient errors (allows retry), mark failed for permanent
      await updateScheduledEmailStatus(email.id, isTransient ? "pending" : "failed");
    }
  }
}

const scheduledSendChecker = createBackgroundChecker("ScheduledSend", checkScheduledEmails);
export const startScheduledSendChecker = scheduledSendChecker.start;
export const stopScheduledSendChecker = scheduledSendChecker.stop;
