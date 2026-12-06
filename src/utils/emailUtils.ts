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
