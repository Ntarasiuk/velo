import { getDb } from "../db/connection";
import { getEmailProvider } from "../email/providerFactory";
import { cacheAttachment, loadCachedAttachment } from "./cacheManager";

export interface PreviewAttachment {
  id: string;
  messageId: string;
  accountId: string;
  filename: string;
  mimeType: string;
  size: number;
  remoteId: string | null;
  localPath: string | null;
}

export interface ThreadPreviews {
  items: PreviewAttachment[];
  /** Attachments beyond the ones shown. */
  more: number;
}

const PER_THREAD = 4;
/** Images this small are almost always signature logos or icons, not content. */
const MIN_IMAGE_BYTES = 20 * 1024;
// Names mail clients and signature tools give to logos, icons and social badges.
const DECORATION_NAME =
  /^(image|outlook|att)[-_ ]?\d+\.|logo|signature|\bsig\b|icon|banner|badge|footer|header|spacer|pixel|facebook|twitter|linkedin|instagram|youtube|tiktok|whatsapp/i;
/** Below this a picture is an icon; wider than 4:1 or taller than 1:4 it is a banner or rule. */
const MIN_PHOTO_WIDTH = 200;
const MIN_PHOTO_HEIGHT = 120;
const MAX_ASPECT = 4;

/** What a thumbnail load can come back with besides a URL. */
export const NOT_A_PHOTO = "not-a-photo";
const MAX_THUMB_SOURCE_BYTES = 8 * 1024 * 1024;
const THUMB_WIDTH = 320;
const CONCURRENCY = 3;

export const isImage = (a: PreviewAttachment) => a.mimeType.startsWith("image/");

/** Real attachments (not inline images) of the given threads, newest message first. */
export async function getAttachmentPreviews(threadIds: string[]): Promise<Map<string, ThreadPreviews>> {
  const out = new Map<string, ThreadPreviews>();
  if (threadIds.length === 0) return out;
  const db = await getDb();
  for (let i = 0; i < threadIds.length; i += 200) {
    const batch = threadIds.slice(i, i + 200);
    const placeholders = batch.map((_, n) => `$${n + 1}`).join(",");
    const rows = await db.select<
      { id: string; message_id: string; account_id: string; filename: string | null; mime_type: string | null; size: number | null; gmail_attachment_id: string | null; local_path: string | null; content_id: string | null; thread_id: string }[]
    >(
      `SELECT a.id, a.message_id, a.account_id, a.filename, a.mime_type, a.size, a.gmail_attachment_id, a.local_path, a.content_id, m.thread_id
       FROM attachments a
       JOIN messages m ON m.account_id = a.account_id AND m.id = a.message_id
       WHERE a.is_inline = 0 AND m.thread_id IN (${placeholders})
       ORDER BY m.date DESC`,
      batch,
    );
    for (const r of rows) {
      const mimeType = r.mime_type ?? "application/octet-stream";
      const size = r.size ?? 0;
      if (mimeType.startsWith("image/")) {
        // Logos and signature art: tiny, referenced from the body, or named like one.
        const decoration =
          (size > 0 && size < MIN_IMAGE_BYTES) || !!r.content_id || DECORATION_NAME.test(r.filename ?? "");
        if (decoration) continue;
      }
      let entry = out.get(r.thread_id);
      if (!entry) {
        entry = { items: [], more: 0 };
        out.set(r.thread_id, entry);
      }
      if (entry.items.length >= PER_THREAD) {
        entry.more++;
        continue;
      }
      entry.items.push({
        id: r.id,
        messageId: r.message_id,
        accountId: r.account_id,
        filename: r.filename ?? "Attachment",
        mimeType,
        size,
        remoteId: r.gmail_attachment_id,
        localPath: r.local_path,
      });
    }
  }
  return out;
}

const thumbs = new Map<string, Promise<string | null>>();
let active = 0;
const waiting: (() => void)[] = [];

async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= CONCURRENCY) await new Promise<void>((resolve) => waiting.push(resolve));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

function decodeBase64Url(data: string): Uint8Array {
  const bin = atob(data.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Shrink to list size so a page of photos does not hold full-resolution images in memory. */
async function downscale(bytes: Uint8Array, mimeType: string): Promise<string> {
  const fullUrl = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: mimeType }));
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = fullUrl;
    await img.decode();
    const { naturalWidth: w, naturalHeight: h } = img;
    if (w < MIN_PHOTO_WIDTH || h < MIN_PHOTO_HEIGHT || w / h > MAX_ASPECT || h / w > MAX_ASPECT) return NOT_A_PHOTO;
    if (img.naturalWidth <= THUMB_WIDTH * 1.5) {
      // Small already; keep the original bytes.
      return URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: mimeType }));
    }
    const scale = THUMB_WIDTH / img.naturalWidth;
    const canvas = document.createElement("canvas");
    canvas.width = THUMB_WIDTH;
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
    if (!blob) throw new Error("encode failed");
    return URL.createObjectURL(blob);
  } finally {
    URL.revokeObjectURL(fullUrl);
  }
}

async function loadThumb(att: PreviewAttachment): Promise<string | null> {
  try {
    let bytes = att.localPath ? await loadCachedAttachment(att.localPath) : null;
    if (!bytes) {
      if (!att.remoteId) return null;
      const provider = await getEmailProvider(att.accountId);
      const response = await provider.fetchAttachment(att.messageId, att.remoteId);
      bytes = decodeBase64Url(response.data);
      cacheAttachment(att.id, bytes).catch(() => {});
    }
    return await downscale(bytes, att.mimeType);
  } catch {
    return null;
  }
}

/**
 * Object URL of a small preview of an image attachment; null when it cannot be
 * loaded, NOT_A_PHOTO when its size or shape says logo or banner. Cached for the session.
 */
export function getAttachmentThumb(att: PreviewAttachment): Promise<string | null> {
  if (!isImage(att) || att.size > MAX_THUMB_SOURCE_BYTES) return Promise.resolve(null);
  let pending = thumbs.get(att.id);
  if (!pending) {
    pending = limited(() => loadThumb(att));
    thumbs.set(att.id, pending);
  }
  return pending;
}
