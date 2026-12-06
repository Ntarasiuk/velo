import { useRef, useCallback, useLayoutEffect, useMemo, useState, useEffect } from "react";
import { ImageOff, EyeOff, Scissors, Ellipsis } from "lucide-react";
import { splitQuotedHtml, splitQuotedText } from "@/utils/quotedText";
import { stripTrackers } from "@/utils/trackerDetector";
import { addClip } from "@/services/db/clips";
import { EXTRAS_CHANGED } from "@/services/threadExtrasActions";
import { Button as UiButton } from "@ui-sdk/react/button";
import { openUrl } from "@tauri-apps/plugin-opener";
import { registerMailFrame, recordAnchorClick } from "@/services/linkClicks";
import { stripRemoteImages, hasBlockedImages } from "@/utils/imageBlocker";
import { addToAllowlist } from "@/services/db/imageAllowlist";
import { escapeHtml, sanitizeHtml } from "@/utils/sanitize";
import { useUIStore } from "@/stores/uiStore";
import type { DbAttachment } from "@/services/db/attachments";

// Text-link actions inside the banner; ui-sdk's default button height, padding, border and fill are reset.
const INLINE_ACTION = "h-auto p-0 border-0 bg-transparent text-[12px] font-medium text-accent hover:text-accent-hover";

interface EmailRendererProps {
  html: string | null;
  text: string | null;
  blockImages?: boolean;
  senderAddress?: string | null;
  accountId?: string | null;
  senderAllowlisted?: boolean;
  messageId?: string | null;
  inlineAttachments?: DbAttachment[];
  /** With a thread id, selected text can be saved as a clip. */
  threadId?: string | null;
}

export function EmailRenderer({
  html,
  text,
  blockImages = false,
  senderAddress,
  accountId,
  senderAllowlisted = false,
  messageId,
  inlineAttachments,
  threadId,
}: EmailRendererProps) {
  const [clipStatus, setClipStatus] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);
  const rafRef = useRef<number>(0);
  const [overrideShow, setOverrideShow] = useState(false);
  const [showQuoted, setShowQuoted] = useState(false);
  const [cidMap, setCidMap] = useState<Map<string, string>>(new Map());

  const theme = useUIStore((s) => s.theme);
  const isDark = theme === "dark"
    || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);

  const shouldBlock = blockImages && !senderAllowlisted && !overrideShow;

  // Resolve cid: references by fetching inline attachment data
  useEffect(() => {
    if (!accountId || !messageId || !inlineAttachments?.length) return;

    const cidAttachments = inlineAttachments.filter(
      (a) => a.content_id && a.gmail_attachment_id,
    );
    if (cidAttachments.length === 0) return;

    let cancelled = false;

    (async () => {
      try {
        const { getEmailProvider } = await import("@/services/email/providerFactory");
        const provider = await getEmailProvider(accountId);
        const resolved = new Map<string, string>();

        await Promise.all(
          cidAttachments.map(async (att) => {
            try {
              const response = await provider.fetchAttachment(
                messageId,
                att.gmail_attachment_id!,
              );
              const base64 = response.data.replace(/-/g, "+").replace(/_/g, "/");
              resolved.set(att.content_id!, `data:${att.mime_type ?? "image/png"};base64,${base64}`);
            } catch {
              // Skip individual failures
            }
          }),
        );

        if (!cancelled && resolved.size > 0) {
          setCidMap(resolved);
        }
      } catch {
        // Non-critical — images just won't render
      }
    })();

    return () => { cancelled = true; };
  }, [accountId, messageId, inlineAttachments]);

  // Sanitize once — reused by both content and blocked-image check
  // Tracking pixels are removed whether or not other remote images are shown.
  const { sanitizedBody, trackers } = useMemo(() => {
    if (!html) return { sanitizedBody: null, trackers: [] as string[] };
    const result = stripTrackers(sanitizeHtml(html));
    return { sanitizedBody: result.html, trackers: result.trackers };
  }, [html]);

  const isPlainText = !sanitizedBody;

  // Earlier messages quoted under a reply are hidden until asked for.
  const quote = useMemo(
    () => (sanitizedBody ? splitQuotedHtml(sanitizedBody) : splitQuotedText(text ?? "")),
    [sanitizedBody, text],
  );
  const hideQuote = quote.hasQuote && !showQuoted;

  const bodyHtml = useMemo(() => {
    const plain = hideQuote ? quote.body : text ?? "";
    let body = (hideQuote && sanitizedBody ? quote.body : sanitizedBody)
      ?? `<pre style="white-space: pre-wrap; font-family: inherit;">${escapeHtml(plain)}</pre>`;

    if (shouldBlock && sanitizedBody) {
      body = stripRemoteImages(body);
    }

    // Replace cid: references with resolved data URIs
    if (cidMap.size > 0) {
      body = body.replace(
        /\bcid:([^"'\s)]+)/gi,
        (match, cidRef: string) => cidMap.get(cidRef) ?? match,
      );
    }

    return body;
  }, [sanitizedBody, text, shouldBlock, cidMap, hideQuote, quote]);

  const blocked = useMemo(() => {
    if (!shouldBlock || !sanitizedBody) return false;
    return hasBlockedImages(stripRemoteImages(sanitizedBody));
  }, [shouldBlock, sanitizedBody]);

  // Write content directly into iframe document — synchronous, no srcDoc async parsing
  useLayoutEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;

    observerRef.current?.disconnect();

    const doc = iframe.contentDocument;
    if (!doc) return;

    doc.open();
    // Plain text: blend with app theme (dark text on light bg, light text on dark bg)
    // HTML emails: always render on a light background since senders design for white/light
    const plainTextDark = isDark && isPlainText;
    const htmlDark = isDark && !isPlainText;
    doc.write(`<!DOCTYPE html>
<html>
<head>
  <style>
    /* Must match the app's color scheme when the body is transparent: a frame whose scheme differs from its host gets an opaque white canvas, which hid light text. */
    :root { color-scheme: ${plainTextDark ? "dark" : "light"}; }
    body {
      margin: 0;
      padding: 16px;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: 14px;
      line-height: 1.6;
      color: ${plainTextDark ? "#e5e7eb" : "#1f2937"};
      background: ${htmlDark ? "#f8f9fa" : "transparent"};
      word-wrap: break-word;
      overflow-wrap: break-word;
      overflow: hidden;
    }
    img { max-width: 100%; height: auto; }
    a { color: ${plainTextDark ? "#60a5fa" : "#3b82f6"}; }
    blockquote {
      border-left: 3px solid ${plainTextDark ? "#4b5563" : "#d1d5db"};
      margin: 8px 0;
      padding: 4px 12px;
      color: ${plainTextDark ? "#9ca3af" : "#6b7280"};
    }
    pre { overflow-x: auto; }
    table { max-width: 100%; }
  </style>
</head>
<body>${bodyHtml}</body>
</html>`);
    doc.close();

    // Calculate and set height synchronously before paint
    const applyHeight = () => {
      if (!doc.body) return;
      const h = doc.body.scrollHeight;
      if (h > 0) {
        iframe.style.height = h + "px";
      }
    };
    applyHeight();

    // Watch for dynamic changes (images loading, etc.) — batched with rAF
    const resizeObserver = new ResizeObserver(() => {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(applyHeight);
    });
    resizeObserver.observe(doc.body);
    observerRef.current = resizeObserver;

    // Links open in the default browser. WebKit runs no click handlers in this
    // script-less frame, so the click handler only serves other webviews; on macOS
    // the link navigates the frame and the Rust "external-links" plugin takes it
    // from there. A target would ask for a popup, which the sandbox refuses.
    for (const link of doc.querySelectorAll("a[target], area[target]")) {
      link.removeAttribute("target");
    }
    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const anchor = target.closest("a");
      if (anchor?.href) {
        e.preventDefault();
        recordAnchorClick(doc, anchor);
        openUrl(anchor.href).catch((err) => {
          console.error("Failed to open link:", err);
        });
      }
    };
    doc.addEventListener("click", handleClick);
    const unregister = registerMailFrame(doc, {
      accountId: accountId ?? null,
      threadId: threadId ?? null,
      messageId: messageId ?? null,
      senderAddress: senderAddress ?? null,
    });

    return () => {
      unregister();
      doc.removeEventListener("click", handleClick);
      observerRef.current?.disconnect();
      cancelAnimationFrame(rafRef.current);
    };
  }, [bodyHtml, isDark, isPlainText, accountId, threadId, messageId, senderAddress]);

  const handleLoadImages = useCallback(() => {
    setOverrideShow(true);
  }, []);

  const handleAlwaysLoad = useCallback(async () => {
    if (accountId && senderAddress) {
      await addToAllowlist(accountId, senderAddress);
    }
    setOverrideShow(true);
  }, [accountId, senderAddress]);

  // The message frame is sandboxed without scripts, and WebKit delivers no events
  // from it, so the selection is read when the button is pressed, not tracked.
  const saveClip = async () => {
    if (!accountId || !threadId) return;
    const text = iframeRef.current?.contentDocument?.getSelection()?.toString().trim() ?? "";
    if (text) {
      await addClip(accountId, threadId, messageId ?? null, text);
      window.dispatchEvent(new Event(EXTRAS_CHANGED));
    }
    setClipStatus(text ? "Saved to Clips" : "Select text first");
    setTimeout(() => setClipStatus(null), 2000);
  };

  return (
    <div className="group/renderer relative">
      {threadId && accountId && (
        // Zero-height sticky row: floats over the message's top-right corner without taking space.
        <div className="sticky top-2 z-10 flex h-0 justify-end pr-2">
          <UiButton
            onClick={saveClip}
            aria-label="Save selected text as a clip"
            className={`h-7 gap-1.5 rounded-md border-0 bg-accent px-2.5 text-[12px] font-medium text-white shadow-sm hover:bg-accent-hover transition-opacity duration-150 ease-out focus-visible:opacity-100 group-hover/renderer:opacity-100 ${
              clipStatus ? "opacity-100" : "opacity-0"
            }`}
          >
            <Scissors size={12} aria-hidden="true" />
            {clipStatus ?? "Save clip"}
          </UiButton>
        </div>
      )}
      {trackers.length > 0 && (
        <div className="flex items-center gap-2 px-3 py-2 mb-2 text-[12px] bg-bg-tertiary/70 rounded-lg">
          <EyeOff size={14} className="text-text-tertiary shrink-0" aria-hidden="true" />
          <span className="text-text-secondary">
            Blocked {trackers.length === 1 ? "a tracker" : `${trackers.length} trackers`} from {trackers.join(", ")}.
          </span>
        </div>
      )}
      {blocked && (
        <div className="flex items-center gap-2 px-3 py-2 mb-2 text-[12px] bg-bg-tertiary/70 rounded-lg">
          <ImageOff size={14} className="text-text-tertiary shrink-0" />
          <span className="text-text-secondary">
            Images hidden to protect your privacy.
          </span>
          <UiButton onClick={handleLoadImages} className={INLINE_ACTION}>
            Load images
          </UiButton>
          {senderAddress && accountId && (
            <UiButton onClick={handleAlwaysLoad} className={INLINE_ACTION}>
              Always load from sender
            </UiButton>
          )}
        </div>
      )}
      <iframe
        ref={iframeRef}
        sandbox="allow-same-origin"
        className={`w-full border-0 ${isDark && !isPlainText ? "rounded-md" : ""}`}
        style={{ overflow: "hidden" }}
        title="Email content"
      />
      {quote.hasQuote && (
        <UiButton
          onClick={() => setShowQuoted((v) => !v)}
          aria-label={showQuoted ? "Hide quoted text" : "Show quoted text"}
          aria-expanded={showQuoted}
          className="ml-4 mb-2 h-5 w-8 min-w-0 rounded-full border-0 bg-bg-tertiary p-0 text-text-tertiary transition-colors duration-150 ease-out hover:bg-bg-hover hover:text-text-primary"
        >
          <Ellipsis size={14} aria-hidden="true" />
        </UiButton>
      )}
    </div>
  );
}

