import { emit, listen } from "@tauri-apps/api/event";
import type { ComposerAttachment } from "@/stores/composerStore";

/** Attachments are too big for a window URL: a popped-out composer asks the window it came from for them. */
const REQUEST = "velo-composer-handoff-request";
const REPLY = "velo-composer-handoff";

type Wire = Omit<ComposerAttachment, "file">;
interface Reply {
  label: string;
  attachments: Wire[];
}

const waiting = new Map<string, Wire[]>();
let listening: Promise<unknown> | null = null;

/** Keeps `attachments` for the new window `label` until it asks (or a minute passes). */
export async function stashForWindow(label: string, attachments: ComposerAttachment[]): Promise<void> {
  if (attachments.length === 0) return;
  waiting.set(label, attachments.map(({ file: _file, ...rest }) => rest));
  setTimeout(() => waiting.delete(label), 60_000);
  listening ??= listen<{ label: string }>(REQUEST, (e) => {
    const found = waiting.get(e.payload.label);
    if (!found) return;
    waiting.delete(e.payload.label);
    void emit<Reply>(REPLY, { label: e.payload.label, attachments: found });
  });
  await listening;
}

function toFile(a: Wire): File {
  const bin = atob(a.content);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], a.filename, { type: a.mimeType });
}

/** Attachments stashed for this window, or none after `timeoutMs`. */
export async function receiveHandoff(label: string, timeoutMs = 3000): Promise<ComposerAttachment[]> {
  let unlisten: (() => void) | undefined;
  try {
    const got = new Promise<Wire[]>((resolve) => {
      void listen<Reply>(REPLY, (e) => {
        if (e.payload.label === label) resolve(e.payload.attachments);
      }).then((fn) => {
        unlisten = fn;
        void emit(REQUEST, { label });
      });
      setTimeout(() => resolve([]), timeoutMs);
    });
    return (await got).map((a) => ({ ...a, file: toFile(a) }));
  } finally {
    unlisten?.();
  }
}
