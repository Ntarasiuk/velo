/**
 * Normalize an email address for case-insensitive comparison.
 * Email addresses are case-insensitive per RFC 5321.
 */
export function normalizeEmail(email: string): string {
  return email.toLowerCase().trim();
}

const TWO_PART_TLDS = new Set(["co.uk", "com.au", "co.nz", "co.jp", "com.br", "co.in", "org.uk", "ac.uk", "com.mx", "co.za"]);

/** The organisation's domain of an address: a@mail.stripe.com → stripe.com, a@news.bbc.co.uk → bbc.co.uk. */
export function registrableDomain(email: string): string | null {
  const host = email.split("@")[1]?.toLowerCase().trim();
  if (!host || !host.includes(".")) return null;
  const labels = host.split(".");
  const lastTwo = labels.slice(-2).join(".");
  return TWO_PART_TLDS.has(lastTwo) && labels.length >= 3 ? labels.slice(-3).join(".") : lastTwo;
}

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Gmail snippets arrive HTML-escaped ("Men&#39;s"); turn them back into plain text. */
export function decodeEntities(text: string): string;
export function decodeEntities(text: string | null): string | null;
export function decodeEntities(text: string | null): string | null {
  if (!text || !text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}
