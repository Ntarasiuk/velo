import { memo, useEffect, useRef, useState } from "react";
import { FileText, Film, Image as ImageIcon, Music, Paperclip, type LucideIcon } from "lucide-react";
import {
  getAttachmentThumb,
  NOT_A_PHOTO,
  isImage,
  type PreviewAttachment,
  type ThreadPreviews,
} from "@/services/attachments/previews";

function iconFor(mimeType: string): LucideIcon {
  if (mimeType.startsWith("image/")) return ImageIcon;
  if (mimeType.startsWith("video/")) return Film;
  if (mimeType.startsWith("audio/")) return Music;
  if (mimeType === "application/pdf" || mimeType.startsWith("text/") || /word|document|sheet|presentation/.test(mimeType)) return FileText;
  return Paperclip;
}

function FileChip({ att }: { att: PreviewAttachment }) {
  const Icon = iconFor(att.mimeType);
  return (
    <span className="inline-flex h-7 max-w-44 shrink-0 items-center gap-1.5 rounded-full border border-border-primary px-2.5 text-xs text-text-secondary">
      <Icon size={12} className="shrink-0 text-text-tertiary" aria-hidden="true" />
      <span className="truncate">{att.filename}</span>
    </span>
  );
}

function ImageThumb({ att }: { att: PreviewAttachment }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [hidden, setHidden] = useState(false);

  // Fetch only once the row is near the viewport; a long list never loads them all.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        void getAttachmentThumb(att).then((result) => {
          if (cancelled) return;
          if (result === NOT_A_PHOTO) setHidden(true);
          else if (result) setUrl(result);
          else setFailed(true);
        });
      },
      { rootMargin: "200px" },
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [att]);

  if (hidden) return null;
  if (failed) return <FileChip att={att} />;
  return (
    <span
      ref={ref}
      title={att.filename}
      className="block h-16 w-24 shrink-0 overflow-hidden rounded-md border border-border-primary bg-bg-tertiary"
    >
      {url && <img src={url} alt={att.filename} draggable={false} className="h-full w-full object-cover" />}
    </span>
  );
}

/** Attachment previews under a thread row: thumbnails for images, named chips for files. */
export const AttachmentStrip = memo(function AttachmentStrip({ previews }: { previews: ThreadPreviews }) {
  return (
    <span className="mt-1.5 flex items-end gap-2 overflow-hidden">
      {previews.items.map((att) => (isImage(att) ? <ImageThumb key={att.id} att={att} /> : <FileChip key={att.id} att={att} />))}
      {previews.more > 0 && <span className="shrink-0 pb-1.5 text-xs text-text-tertiary">+{previews.more}</span>}
    </span>
  );
});
