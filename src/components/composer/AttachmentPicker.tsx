import { useRef , type RefObject } from "react";
import { Paperclip, X } from "lucide-react";
import { useComposerStore, type ComposerAttachment } from "@/stores/composerStore";
import { readFileAsBase64 } from "@/utils/fileUtils";
import { formatFileSize } from "@/utils/fileTypeHelpers";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Tooltip } from "@/components/ui/Tooltip";

const MAX_TOTAL_SIZE = 24 * 1024 * 1024; // 24MB

export function AttachmentPicker({ inputRef: externalRef }: { inputRef?: RefObject<HTMLInputElement | null> } = {}) {
  const ownRef = useRef<HTMLInputElement | null>(null);
  // With an outside ref, the caller renders the attach button (e.g. in its footer).
  const inputRef = externalRef ?? ownRef;
  const attachments = useComposerStore((s) => s.attachments);
  const addAttachment = useComposerStore((s) => s.addAttachment);
  const removeAttachment = useComposerStore((s) => s.removeAttachment);

  const totalSize = attachments.reduce((sum, a) => sum + a.size, 0);

  const handleFiles = async (files: FileList) => {
    for (const file of Array.from(files)) {
      if (totalSize + file.size > MAX_TOTAL_SIZE) {
        console.warn("Attachment size limit exceeded (24MB)");
        break;
      }
      const content = await readFileAsBase64(file);
      const attachment: ComposerAttachment = {
        id: crypto.randomUUID(),
        file,
        filename: file.name,
        mimeType: file.type || "application/octet-stream",
        size: file.size,
        content,
      };
      addAttachment(attachment);
    }
    // Reset input so re-selecting the same file works
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <div className="px-4 shrink-0">
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handleFiles(e.target.files);
        }}
      />

      <div className={`flex items-center gap-2 flex-wrap ${attachments.length > 0 ? "py-2" : ""}`}>
        {!externalRef && (
          <Tooltip content="Attach files" type="description">
            <Button
              variant="ghost"
              size="xs"
              icon={<Paperclip />}
              onClick={() => inputRef.current?.click()}
              className="-ml-2 my-0.5"
            >
              Attach
            </Button>
          </Tooltip>
        )}
        {attachments.map((att) => (
          <div
            key={att.id}
            className="flex items-center gap-1.5 bg-bg-secondary border border-border-secondary rounded-md px-2 py-1 text-xs"
          >
            <span className="text-text-primary truncate max-w-[150px]">
              {att.filename}
            </span>
            <span className="text-text-tertiary">
              {formatFileSize(att.size)}
            </span>
            <IconButton
              label={`Remove ${att.filename}`}
              tooltip={false}
              icon={<X className="size-3" />}
              size="xs"
              onClick={() => removeAttachment(att.id)}
              className="size-4 p-0"
            />
          </div>
        ))}

        {attachments.length > 0 && (
          <span className="text-xs text-text-tertiary">
            {formatFileSize(totalSize)} total
          </span>
        )}
      </div>
    </div>
  );
}
