/** Time allowed for a request with no body to answer and finish. */
export const FETCH_TIMEOUT_MS = 60_000;
/** Extra time per byte of a string body, so large uploads (a send with attachments) aren't cut off: 1 min per ~1.2 MB. */
const MS_PER_BODY_BYTE = 1 / 20;

/**
 * fetch that gives up instead of waiting forever. A request that never answers
 * (after sleep, or a network switch mid-request) would otherwise hold the sync
 * queue, which runs one account at a time, until the app restarts.
 */
export function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs?: number): Promise<Response> {
  const bodyBytes = typeof init.body === "string" ? init.body.length : 0;
  const ms = timeoutMs ?? FETCH_TIMEOUT_MS + Math.ceil(bodyBytes * MS_PER_BODY_BYTE);
  const timeout = AbortSignal.timeout(ms);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(url, { ...init, signal });
}
