/**
 * Gmail HTTP batch requests (https://gmail.googleapis.com/batch/gmail/v1).
 *
 * One multipart/mixed POST carries up to 100 calls (Google recommends 50 or
 * fewer). Every inner call still counts against quota on its own, and each
 * part of the response carries its own HTTP status.
 */

export const BATCH_ENDPOINT = "https://gmail.googleapis.com/batch/gmail/v1";
/** Inner calls per batch request; Google recommends no more than 50. */
export const BATCH_MAX_CALLS = 50;
/** Path every inner call starts with; callers give the part after `/users/me`. */
const INNER_PREFIX = "/gmail/v1/users/me";

export interface BatchCall {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Path after `/users/me`, with its query string, e.g. `/threads/abc?format=full`. */
  path: string;
  body?: unknown;
}

export interface BatchPart<T = unknown> {
  /** HTTP status of this call; 0 when no response came back for it. */
  status: number;
  headers: Record<string, string>;
  /** Parsed JSON body, or undefined when empty / not JSON. */
  body: T | undefined;
  /** Raw body text, kept for error messages. */
  text: string;
}

export function newBoundary(): string {
  return `batch_velo_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

/** Build the multipart/mixed body for `calls`. Part i carries Content-ID <item-i>. */
export function buildBatchBody(calls: BatchCall[], boundary: string): string {
  let out = "";
  calls.forEach((call, i) => {
    out += `--${boundary}\r\nContent-Type: application/http\r\nContent-ID: <item-${i}>\r\n\r\n`;
    out += `${call.method} ${INNER_PREFIX}${call.path}\r\n`;
    if (call.body !== undefined) {
      out += `Content-Type: application/json\r\n\r\n${JSON.stringify(call.body)}\r\n`;
    } else {
      out += "\r\n";
    }
  });
  out += `--${boundary}--\r\n`;
  return out;
}

/** The boundary named in a multipart Content-Type header. */
export function boundaryOf(contentType: string | null | undefined): string | null {
  const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType ?? "");
  return m ? (m[1] ?? m[2] ?? null) : null;
}

function splitHead(text: string): [string, string] {
  const m = /\r?\n\r?\n/.exec(text);
  if (!m) return [text, ""];
  return [text.slice(0, m.index), text.slice(m.index + m[0].length)];
}

function parseHeaders(block: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const at = line.indexOf(":");
    if (at <= 0) continue;
    headers[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim();
  }
  return headers;
}

/**
 * Parse a batch response into one part per call, in call order. Parts are
 * matched by Content-ID (`response-item-i`) and fall back to their position.
 * Calls with no part in the response get status 0.
 */
export function parseBatchResponse<T = unknown>(
  text: string,
  contentType: string | null,
  callCount: number,
): BatchPart<T>[] {
  let boundary = boundaryOf(contentType);
  if (!boundary) {
    const first = /^\s*--([^\r\n]+)/.exec(text);
    boundary = first ? first[1]!.trim() : null;
  }
  const out: (BatchPart<T> | undefined)[] = new Array(callCount).fill(undefined);
  if (!boundary) return out.map(() => missingPart<T>());

  const segments = text.split(`--${boundary}`);
  let position = 0;
  // segments[0] is the preamble; a segment starting with "--" is the close delimiter.
  for (const raw of segments.slice(1)) {
    if (raw.startsWith("--")) break;
    const segment = raw.replace(/^\r?\n/, "");
    const [partHeadBlock, http] = splitHead(segment);
    const partHeaders = parseHeaders(partHeadBlock);
    const [statusAndHeaders, rawBody] = splitHead(http);
    const lines = statusAndHeaders.split(/\r?\n/);
    const statusMatch = /^HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(lines[0] ?? "");
    const status = statusMatch ? parseInt(statusMatch[1]!, 10) : 0;
    const headers = parseHeaders(lines.slice(1).join("\n"));
    const bodyText = rawBody.replace(/\r?\n$/, "").trim();
    let body: T | undefined;
    if (bodyText) {
      try {
        body = JSON.parse(bodyText) as T;
      } catch {
        body = undefined;
      }
    }

    const idMatch = /response-item-(\d+)/.exec(partHeaders["content-id"] ?? "");
    let index = idMatch ? parseInt(idMatch[1]!, 10) : position;
    if (index >= callCount || out[index]) index = out.findIndex((p) => !p);
    position++;
    if (index < 0) continue;
    out[index] = { status, headers, body, text: bodyText };
  }
  return out.map((p) => p ?? missingPart<T>());
}

function missingPart<T>(): BatchPart<T> {
  return { status: 0, headers: {}, body: undefined, text: "No response for this call" };
}

const RATE_LIMIT_REASON = /ratelimitexceeded|userratelimitexceeded|resource_exhausted|quota/i;

/** Rate-limit and server errors are worth retrying; everything else is final. */
export function isRetryableStatus(status: number, bodyText = ""): boolean {
  if (status === 0 || status === 429 || status >= 500) return true;
  return status === 403 && RATE_LIMIT_REASON.test(bodyText);
}

/** Wait before retry `attempt` (1-based): Retry-After when given (capped), else exponential with jitter. */
export function retryDelayMs(attempt: number, baseMs: number, retryAfter?: string | null): number {
  const seconds = retryAfter ? parseInt(retryAfter, 10) : NaN;
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds, 32) * 1000;
  const exp = baseMs * Math.pow(2, attempt - 1);
  return Math.min(exp + Math.random() * baseMs * 0.25, 32_000);
}
