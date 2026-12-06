import { useEffect } from "react";
import { flushPendingSend, hasPendingSend } from "@/services/composer/pendingSend";

/** In a secondary window, closing during the undo delay would drop the message: send it first. */
export function useFlushSendOnClose(): void {
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => {
      const win = getCurrentWindow();
      return win.onCloseRequested(async (event) => {
        if (!hasPendingSend()) return;
        event.preventDefault();
        await flushPendingSend();
        await win.destroy();
      });
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    }).catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);
}
