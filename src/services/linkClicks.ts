import { listen } from "@tauri-apps/api/event";
import { addLinkClick } from "@/services/db/linkClicks";

/** The message a rendered mail frame belongs to. */
export interface FrameSource {
  accountId: string | null;
  threadId: string | null;
  messageId: string | null;
  senderAddress: string | null;
}

// Mail frames on screen. On macOS a click in one reaches us only as a URL from the
// Rust side, so the frames are searched for the link to learn which message it was in.
const frames = new Map<Document, FrameSource>();

export function registerMailFrame(doc: Document, source: FrameSource): () => void {
  frames.set(doc, source);
  return () => {
    frames.delete(doc);
  };
}

function sameUrl(a: string, b: string): boolean {
  try {
    return new URL(a).href === new URL(b).href;
  } catch {
    return a === b;
  }
}

/** Record a click on a link in a known frame (webviews that deliver the click itself). */
export function recordAnchorClick(doc: Document, anchor: HTMLAnchorElement): void {
  const source = frames.get(doc);
  void save(anchor.href, anchor.textContent, source);
}

function save(url: string, linkText: string | null, source: FrameSource | undefined): Promise<void> {
  return addLinkClick({
    accountId: source?.accountId ?? null,
    threadId: source?.threadId ?? null,
    messageId: source?.messageId ?? null,
    senderAddress: source?.senderAddress ?? null,
    url,
    linkText,
  }).catch((err) => console.error("Failed to record link click:", err));
}

function recordOpenedUrl(url: string): void {
  for (const [doc, source] of frames) {
    for (const anchor of doc.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      if (sameUrl(anchor.href, url)) {
        void save(url, anchor.textContent, source);
        return;
      }
    }
  }
  // Opened from outside a mail frame (settings, unsubscribe): not a mail click.
}

let started = false;

export function startLinkClickRecorder(): void {
  if (started) return;
  started = true;
  void listen<string>("external-link-opened", (event) => recordOpenedUrl(event.payload));
}
