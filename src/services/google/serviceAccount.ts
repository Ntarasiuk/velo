/**
 * Google service-account auth with domain-wide delegation: sign a JWT with
 * the service account's private key, impersonating a Workspace user, and
 * exchange it for a short-lived access token. No refresh token exists; a new
 * token is minted whenever the old one expires.
 */

const DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";

/**
 * Scope sets tried in order. Delegation only succeeds when every requested
 * scope was authorised in the Workspace admin console, so fall back from the
 * full set to mail-only variants.
 */
const SCOPE_CANDIDATES: string[][] = [
  [
    "https://www.googleapis.com/auth/gmail.modify",
    "https://www.googleapis.com/auth/calendar",
  ],
  ["https://www.googleapis.com/auth/gmail.modify"],
  ["https://mail.google.com/"],
];

export interface ServiceAccountKey {
  clientEmail: string;
  privateKey: string;
  tokenUri?: string;
}

export interface ServiceAccountToken {
  access_token: string;
  expires_in: number;
}

// Remember which scope set worked per (service account, user) to skip retries.
const workingScopes = new Map<string, string[]>();

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeJson(value: unknown): string {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

export function pemToDer(pem: string): Uint8Array {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function signServiceAccountJwt(
  key: ServiceAccountKey,
  subject: string,
  scopes: string[],
  nowSeconds: number,
): Promise<string> {
  const header = { alg: "RS256", typ: "JWT" };
  const claims = {
    iss: key.clientEmail,
    // No subject: act as the service account itself (e.g. Pub/Sub), not a delegated user.
    ...(subject ? { sub: subject } : {}),
    scope: scopes.join(" "),
    aud: key.tokenUri ?? DEFAULT_TOKEN_URI,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  };
  const signingInput = `${encodeJson(header)}.${encodeJson(claims)}`;

  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(key.privateKey) as unknown as BufferSource,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    new TextEncoder().encode(signingInput) as unknown as BufferSource,
  );
  return `${signingInput}.${base64Url(new Uint8Array(signature))}`;
}

async function requestToken(
  key: ServiceAccountKey,
  subject: string,
  scopes: string[],
): Promise<Response> {
  const assertion = await signServiceAccountJwt(
    key,
    subject,
    scopes,
    Math.floor(Date.now() / 1000),
  );
  return fetch(key.tokenUri ?? DEFAULT_TOKEN_URI, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
}

/** Token for the service account's own identity, for the given scopes. */
export async function mintOwnServiceAccountToken(
  key: ServiceAccountKey,
  scopes: string[],
): Promise<ServiceAccountToken> {
  const response = await requestToken(key, "", scopes);
  if (!response.ok) throw new Error(`Service account sign-in failed: ${await response.text()}`);
  return response.json();
}

/**
 * Mint an access token for `subject` (the mailbox to open).
 */
export async function mintServiceAccountToken(
  key: ServiceAccountKey,
  subject: string,
): Promise<ServiceAccountToken> {
  const cacheKey = `${key.clientEmail}|${subject}`;
  const known = workingScopes.get(cacheKey);
  const candidates = known ? [known] : SCOPE_CANDIDATES;

  let lastError = "";
  for (const scopes of candidates) {
    const response = await requestToken(key, subject, scopes);
    if (response.ok) {
      workingScopes.set(cacheKey, scopes);
      return response.json();
    }
    lastError = await response.text();
    // Only a scope/delegation mismatch is worth retrying with fewer scopes.
    if (!lastError.includes("unauthorized_client") && !lastError.includes("invalid_scope")) break;
  }
  workingScopes.delete(cacheKey);
  throw new Error(`Service account sign-in failed for ${subject}: ${lastError}`);
}
