import { GmailClient } from "./client";
import { startOAuthFlow } from "./auth";
import { getAllAccounts, getAccount, updateAccountAllTokens, type DbAccount } from "../db/accounts";
import { getSetting, getSecureSetting } from "../db/settings";
import { getCurrentUnixTimestamp } from "@/utils/timestamp";
import { normalizeEmail } from "@/utils/emailUtils";
import { mintServiceAccountToken } from "../google/serviceAccount";

// In-memory cache of active GmailClient instances per account
const clients = new Map<string, GmailClient>();

/**
 * Get or create a GmailClient for the given account.
 */
export async function getGmailClient(
  accountId: string,
): Promise<GmailClient> {
  const existing = clients.get(accountId);
  if (existing) return existing;

  const accounts = await getAllAccounts();
  const account = accounts.find((a) => a.id === accountId);

  if (!account) throw new Error(`Account ${accountId} not found`);
  const client = await buildClient(account);
  if (!client) throw new Error(`Account ${accountId} has no tokens`);

  clients.set(accountId, client);
  return client;
}

function isServiceAccount(account: DbAccount): boolean {
  return account.auth_method === "service_account";
}

/**
 * Build a GmailClient for an account using its own Google connection
 * (per-account OAuth client or service account) or the global client.
 * Returns null when the account lacks the credentials to authenticate.
 */
async function buildClient(account: DbAccount): Promise<GmailClient | null> {
  if (isServiceAccount(account)) {
    const clientEmail = account.oauth_client_id;
    const privateKey = account.oauth_client_secret;
    if (!clientEmail || !privateKey) return null;
    return new GmailClient(
      account.id,
      clientEmail,
      {
        accessToken: account.access_token ?? "",
        refreshToken: "",
        // Force a mint on first use when no token was stored.
        expiresAt: account.access_token ? (account.token_expires_at ?? 0) : 0,
      },
      undefined,
      () => mintServiceAccountToken({ clientEmail, privateKey }, account.email),
    );
  }

  if (!account.access_token || !account.refresh_token) return null;
  let resolved: { clientId: string; clientSecret: string | undefined };
  try {
    resolved = await resolveGoogleClient(account);
  } catch {
    return null;
  }
  return new GmailClient(
    account.id,
    resolved.clientId,
    {
      accessToken: account.access_token,
      refreshToken: account.refresh_token,
      expiresAt: account.token_expires_at ?? 0,
    },
    resolved.clientSecret,
  );
}

/**
 * Remove a client from cache (e.g., on account removal or re-auth).
 */
export function removeClient(accountId: string): void {
  clients.delete(accountId);
}

/**
 * Google OAuth client for an account: its own client when one was supplied
 * at sign-in, otherwise the global one from settings.
 */
export async function resolveGoogleClient(
  account: Pick<DbAccount, "oauth_client_id" | "oauth_client_secret">,
): Promise<{ clientId: string; clientSecret: string | undefined }> {
  if (account.oauth_client_id) {
    return {
      clientId: account.oauth_client_id,
      clientSecret: account.oauth_client_secret ?? undefined,
    };
  }
  return { clientId: await getClientId(), clientSecret: await getClientSecret() };
}

/**
 * Get the Google OAuth client ID from settings.
 */
export async function getClientId(): Promise<string> {
  const clientId = await getSetting("google_client_id");
  if (!clientId) {
    throw new Error("Google Client ID not configured. Go to Settings to set it up.");
  }
  return clientId;
}

/**
 * Get the Google OAuth client secret from settings (optional, for Web app clients).
 */
export async function getClientSecret(): Promise<string | undefined> {
  const clientSecret = await getSecureSetting("google_client_secret");
  return clientSecret ?? undefined;
}

/**
 * Initialize clients for all active accounts on app startup.
 */
export async function initializeClients(): Promise<void> {
  const accounts = await getAllAccounts();

  for (const account of accounts) {
    if (!account.is_active || account.provider !== "gmail_api") continue;
    const client = await buildClient(account);
    if (client) clients.set(account.id, client);
  }
}

/**
 * Re-authorize an existing account to obtain new tokens (e.g., after scope changes).
 * Preserves all local data — only replaces tokens.
 */
export async function reauthorizeAccount(
  accountId: string,
  expectedEmail: string,
): Promise<void> {
  const account = await getAccount(accountId);
  if (!account) throw new Error(`Account ${accountId} not found`);

  if (isServiceAccount(account)) {
    // Nothing to re-consent: just rebuild the client so it mints a new token.
    clients.delete(accountId);
    const rebuilt = await buildClient(account);
    if (!rebuilt) throw new Error("Service account credentials are missing for this account.");
    clients.set(accountId, rebuilt);
    await rebuilt.request("/profile");
    return;
  }

  const { clientId, clientSecret } = await resolveGoogleClient(account);

  const { tokens, userInfo } = await startOAuthFlow(clientId, clientSecret);

  if (normalizeEmail(userInfo.email) !== normalizeEmail(expectedEmail)) {
    throw new Error(
      `Signed in as ${userInfo.email}, but expected ${expectedEmail}. Please sign in with the correct account.`,
    );
  }

  if (!tokens.refresh_token) {
    throw new Error(
      "Google did not return a refresh token. Please revoke app access at https://myaccount.google.com/permissions and try again.",
    );
  }

  const expiresAt = getCurrentUnixTimestamp() + tokens.expires_in;
  await updateAccountAllTokens(accountId, tokens.access_token, tokens.refresh_token, expiresAt);

  // Evict stale client and create a fresh one
  clients.delete(accountId);
  const client = new GmailClient(accountId, clientId, {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt,
  }, clientSecret);
  clients.set(accountId, client);
}
