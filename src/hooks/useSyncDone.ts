import { useEffect } from "react";
import { useDebouncedCallback } from "@tanstack/react-pacer";

/** Fired after a sync or a bulk change; several emitters can fire it back to back. */
export const SYNC_DONE_EVENT = "velo-sync-done";

/**
 * Run `fn` once after a burst of `velo-sync-done` events settles. Always calls
 * the latest `fn`, so callers need not memoize it, and the listener is attached
 * once for the component's lifetime.
 */
export function useSyncDone(fn: () => void, wait = 500): void {
  const debounced = useDebouncedCallback(fn, { wait });
  useEffect(() => {
    const handler = () => debounced();
    window.addEventListener(SYNC_DONE_EVENT, handler);
    return () => window.removeEventListener(SYNC_DONE_EVENT, handler);
  }, [debounced]);
}
