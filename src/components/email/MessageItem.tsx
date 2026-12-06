import { decodeEntities } from "@/utils/emailUtils";
import { useAvatar } from "@/hooks/useAvatar";
import { memo, useState, useRef, useEffect, useMemo, forwardRef } from "react";
import { formatFullDate } from "@/utils/date";
import { EmailRenderer } from "./EmailRenderer";
import { InlineAttachmentPreview } from "./InlineAttachmentPreview";
import { AttachmentList, getAttachmentsForMessage } from "./AttachmentList";
import type { DbMessage } from "@/services/db/messages";
import type { DbAttachment } from "@/services/db/attachments";
import { MailMinus } from "lucide-react";
import { AuthBadge } from "./AuthBadge";
import { AuthWarningBanner } from "./AuthWarningBanner";
import { Button } from "@/components/ui/Button";

interface MessageItemProps {
  message: DbMessage;
  isLast: boolean;
  blockImages?: boolean | null;
  senderAllowlisted?: boolean;
  accountId?: string;
  threadId?: string;
  isSpam?: boolean;
  focused?: boolean;
  onContextMenu?: (e: React.MouseEvent) => void;
}

export const MessageItem = memo(forwardRef<HTMLDivElement, MessageItemProps>(function MessageItem({ message, isLast, blockImages, senderAllowlisted, accountId, threadId, isSpam, focused, onContextMenu }, ref) {
  const [expanded, setExpanded] = useState(isLast);
  const [attachments, setAttachments] = useState<DbAttachment[]>([]);
  const [authBannerDismissed, setAuthBannerDismissed] = useState(false);
  const attachmentsLoadedRef = useRef(false);

  const loadAttachments = async () => {
    if (attachmentsLoadedRef.current) return;
    attachmentsLoadedRef.current = true;
    try {
      const atts = await getAttachmentsForMessage(message.account_id, message.id);
      setAttachments(atts);
    } catch {
      // Non-critical — just show no attachments
    }
  };

  // Load attachments for initially-expanded (last) message on mount
  useEffect(() => {
    if (isLast) {
      loadAttachments();
    }
  }, [isLast]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-expand when focused via keyboard navigation
  useEffect(() => {
    if (focused && !expanded) {
      setExpanded(true);
      loadAttachments();
    }
  }, [focused]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleToggle = () => {
    const willExpand = !expanded;
    setExpanded(willExpand);
    if (willExpand) {
      loadAttachments();
    }
  };

  // Scan HTML body for cid: references — these images are already rendered inline
  const referencedCids = useMemo(() => {
    const cids = new Set<string>();
    if (!message.body_html) return cids;
    const regex = /\bcid:([^"'\s)]+)/gi;
    let m;
    while ((m = regex.exec(message.body_html)) !== null) {
      cids.add(m[1]!);
    }
    return cids;
  }, [message.body_html]);

  const fromDisplay = message.from_name ?? message.from_address ?? "Unknown";
  const avatarUrl = useAvatar(message.from_address);

  return (
    <div ref={ref} className={`border-b border-border-secondary last:border-b-0 transition-colors duration-150 ease-out ${isSpam ? "bg-red-500/8 dark:bg-red-500/10" : ""} ${focused ? "ring-2 ring-inset ring-accent/50 rounded-lg" : ""}`} onContextMenu={onContextMenu}>
      {/* Header — always visible, click to expand/collapse */}
      <button
        onClick={handleToggle}
        className={`w-full text-left px-4 rounded-lg transition-colors duration-150 ease-out ${expanded ? "pt-4 pb-3" : "py-2 hover:bg-bg-hover"}`}
      >
        <div className={`flex gap-3 ${expanded ? "items-start" : "items-center"}`}>
          <div className="size-9 rounded-full bg-bg-tertiary text-text-secondary flex items-center justify-center shrink-0 text-[14px] font-medium">
            {avatarUrl ? (
              <img src={avatarUrl} alt="" className="w-full h-full rounded-full object-cover bg-white" />
            ) : (
              fromDisplay[0]?.toUpperCase()
            )}
          </div>
          <div className={`min-w-0 flex-1 ${expanded ? "" : "flex items-baseline gap-2"}`}>
            <span className="text-[13px] font-semibold text-text-primary flex items-center gap-1 min-w-0 shrink-0 max-w-full">
              <span className="truncate">{fromDisplay}</span>
              <AuthBadge authResults={message.auth_results} />
            </span>
            {!expanded && (
              <span className="text-[12px] text-text-tertiary truncate min-w-0">
                {decodeEntities(message.snippet)}
              </span>
            )}
            {expanded && message.to_addresses && (
              <div className="mt-0.5 text-[12px] text-text-tertiary truncate">
                <span>To: {message.to_addresses}</span>
              </div>
            )}
          </div>
          <span className={`text-[12px] text-text-tertiary tabular-nums whitespace-nowrap shrink-0 ${expanded ? "pt-px" : ""}`}>
            {formatFullDate(message.date)}
          </span>
        </div>
      </button>

      {/* Body — shown when expanded and image setting resolved */}
      {expanded && (
        <div className="px-4 pb-8">
          {!authBannerDismissed && (
            <AuthWarningBanner
              authResults={message.auth_results}
              senderAddress={message.from_address}
              onDismiss={() => setAuthBannerDismissed(true)}
            />
          )}

          {message.list_unsubscribe && (
            <UnsubscribeLink
              header={message.list_unsubscribe}
              postHeader={message.list_unsubscribe_post}
              accountId={accountId ?? message.account_id}
              threadId={threadId ?? message.thread_id}
              fromAddress={message.from_address}
              fromName={message.from_name}
            />
          )}

          {blockImages != null ? (
            <EmailRenderer
              html={message.body_html}
              text={message.body_text}
              blockImages={blockImages}
              senderAddress={message.from_address}
              accountId={message.account_id}
              senderAllowlisted={senderAllowlisted}
              messageId={message.id}
              threadId={message.thread_id}
              inlineAttachments={attachments.filter((a) => a.content_id)}
            />
          ) : (
            <div className="py-8 text-center text-text-tertiary text-[13px]">Loading...</div>
          )}

          <InlineAttachmentPreview
            accountId={message.account_id}
            messageId={message.id}
            attachments={attachments}
            referencedCids={referencedCids}
            onAttachmentClick={() => {}}
          />

          <AttachmentList
            accountId={message.account_id}
            messageId={message.id}
            attachments={attachments}
            referencedCids={referencedCids}
          />
        </div>
      )}
    </div>
  );
}));

export function parseUnsubscribeUrl(header: string): string | null {
  // Prefer https URL over mailto
  const httpMatch = header.match(/<(https?:\/\/[^>]+)>/);
  if (httpMatch?.[1]) return httpMatch[1];
  const mailtoMatch = header.match(/<(mailto:[^>]+)>/);
  if (mailtoMatch?.[1]) return mailtoMatch[1];
  return null;
}

function UnsubscribeLink({
  header,
  postHeader,
  accountId,
  threadId,
  fromAddress,
  fromName,
}: {
  header: string;
  postHeader?: string | null;
  accountId: string;
  threadId: string;
  fromAddress: string | null;
  fromName: string | null;
}) {
  const url = parseUnsubscribeUrl(header);
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "failed">("idle");
  if (!url) return null;

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setStatus("loading");
    try {
      const { executeUnsubscribe } = await import("@/services/unsubscribe/unsubscribeManager");
      const result = await executeUnsubscribe(
        accountId,
        threadId,
        fromAddress ?? "unknown",
        fromName,
        header,
        postHeader ?? null,
      );
      setStatus(result.success ? "done" : "failed");
    } catch (err) {
      console.error("Failed to unsubscribe:", err);
      setStatus("failed");
    }
  };

  return (
    <Button
      variant="ghost"
      size="xs"
      onClick={handleClick}
      disabled={status === "loading" || status === "done"}
      icon={<MailMinus className="size-3" />}
      className={`-ml-2 mb-2 gap-1! text-[12px]! font-normal! hover:bg-transparent! ${
        status === "done"
          ? "text-success!"
          : status === "failed"
            ? "text-danger!"
            : "hover:text-text-secondary!"
      }`}
    >
      {status === "loading" && "Unsubscribing..."}
      {status === "done" && "Unsubscribed"}
      {status === "failed" && "Unsubscribe failed — click to retry"}
      {status === "idle" && "Unsubscribe"}
    </Button>
  );
}

