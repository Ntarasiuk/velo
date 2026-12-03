import { Download, Eye, ExternalLink } from "lucide-react";
import { formatFileSize, getFileIcon, canPreview } from "@/utils/fileTypeHelpers";
import type { AttachmentWithContext } from "@/services/db/attachments";
import { IconButton } from "@/components/ui/IconButton";

interface AttachmentListItemProps {
  attachment: AttachmentWithContext;
  onPreview: () => void;
  onDownload: () => void;
  onJumpToEmail: () => void;
}

function formatShortDate(timestamp: number | null): string {
  if (!timestamp) return "";
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function AttachmentListItem({ attachment, onPreview, onDownload, onJumpToEmail }: AttachmentListItemProps) {
  const previewable = canPreview(attachment.mime_type, attachment.filename);
  const senderName = attachment.from_name || attachment.from_address || "Unknown";

  return (
    <div className="group flex items-center gap-3 px-3 py-2 hover:bg-bg-hover rounded-md transition-colors">
      {/* Icon */}
      <span className="text-lg shrink-0 w-7 text-center">{getFileIcon(attachment.mime_type)}</span>

      {/* Filename */}
      <span className="text-sm text-text-primary truncate min-w-0 flex-1" title={attachment.filename ?? undefined}>
        {attachment.filename ?? "Unnamed"}
      </span>

      {/* Sender */}
      <span className="text-xs text-text-secondary truncate w-36 shrink-0 hidden md:block" title={senderName}>
        {senderName}
      </span>

      {/* Date */}
      <span className="text-xs text-text-tertiary w-24 shrink-0 text-right hidden md:block">
        {formatShortDate(attachment.date)}
      </span>

      {/* Size */}
      <span className="text-xs text-text-tertiary w-16 shrink-0 text-right">
        {attachment.size != null ? formatFileSize(attachment.size) : ""}
      </span>

      {/* Actions */}
      <div className="flex gap-1 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
        {previewable && (
          <IconButton label="Preview" icon={<Eye />} size="xs" onClick={onPreview} />
        )}
        <IconButton label="Download" icon={<Download />} size="xs" onClick={onDownload} />
        <IconButton label="Jump to email" icon={<ExternalLink />} size="xs" onClick={onJumpToEmail} />
      </div>
    </div>
  );
}
