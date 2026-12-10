/**
 * Instant new mail through Gmail push notifications.
 *
 * Gmail publishes "mailbox changed" events to a Cloud Pub/Sub topic
 * (users.watch). Velo pulls them from a subscription with a service account
 * that may only read that subscription, and syncs the account right away.
 * Polling keeps running as a fallback, since notifications can be delayed
 * or dropped. Accounts whose OAuth client lives in another Cloud project
 * can't watch this topic; they stay on polling.
 */
import { readTextFile, remove, exists, BaseDirectory } from "@tauri-apps/plugin-fs";
import { getSetting, setSetting, getSecureSetting, setSecureSetting } from "../db/settings";
import { getAllAccounts } from "../db/accounts";
import { getGmailClient } from "./tokenManager";
import { mintOwnServiceAccountToken, type ServiceAccountKey } from "../google/serviceAccount";
import { fetchWithTimeout } from "@/utils/fetchWithTimeout";

/** Pub/Sub may hold a pull open while it waits for messages; past this, assume the connection died. */
const PULL_TIMEOUT_MS = 120_000;

export interface PushConfig {
  /** projects/{project}/topics/{topic} */
  topic: string;
  /** projects/{project}/subscriptions/{subscription} */
  subscription: string;
}

const CONFIG_SETTING = "gmail_push";
const KEY_SETTING = "gmail_push_sa_key";
const WATCH_SETTING = "gmail_push_watch";
/** Dropped into the app data folder once, imported into secure storage, then deleted. */
const IMPORT_FILE = "gmail-push-sa.json";
const PUBSUB = "https://pubsub.googleapis.com/v1";
const SCOPES = ["https://www.googleapis.com/auth/pubsub"];
/** Google asks for a renewal at least weekly and recommends daily. */
const RENEW_MS = 24 * 3600_000;
/** Several pulls in flight keep delivery latency low (Pub/Sub pull guidance). */
const PULLERS = 2;

type WatchState = Record<string, { expiration: number; renewedAt: number; error?: string }>;

let running = false;
let aborts: AbortController[] = [];
let renewTimer: ReturnType<typeof setInterval> | null = null;
let token: { value: string; expiresAt: number } | null = null;
let onMailboxChanged: ((accountId: string) => void) | null = null;
/** Lower-cased address → account id, for routing notifications. */
let accountsByEmail = new Map<string, string>();
/** When each account last got a push notification (shown in Settings). */
const lastNotified = new Map<string, number>();

export function getLastNotified(): ReadonlyMap<string, number> {
  return lastNotified;
}

/** Pub/Sub requests made since start, to keep an eye on billable volume. */
export const pushStats = { pulls: 0, acks: 0, since: Date.now() };

export async function getPushConfig(): Promise<PushConfig | null> {
  const raw = await getSetting(CONFIG_SETTING);
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as Partial<PushConfig>;
    return c.topic && c.subscription ? { topic: c.topic, subscription: c.subscription } : null;
  } catch {
    return null;
  }
}

export async function setPushConfig(config: PushConfig): Promise<void> {
  await setSetting(CONFIG_SETTING, JSON.stringify(config));
}

/** Import a service-account key file left in the app data folder, then delete it. */
async function importKeyFile(): Promise<void> {
  try {
    if (!(await exists(IMPORT_FILE, { baseDir: BaseDirectory.AppData }))) return;
    const raw = await readTextFile(IMPORT_FILE, { baseDir: BaseDirectory.AppData });
    const parsed = JSON.parse(raw) as { client_email?: string; private_key?: string; token_uri?: string; project_id?: string };
    if (!parsed.client_email || !parsed.private_key) throw new Error("not a service-account key");
    const key: ServiceAccountKey = { clientEmail: parsed.client_email, privateKey: parsed.private_key, tokenUri: parsed.token_uri };
    await setSecureSetting(KEY_SETTING, JSON.stringify(key));
    if (!(await getPushConfig()) && parsed.project_id) {
      await setPushConfig({
        topic: `projects/${parsed.project_id}/topics/velo-gmail`,
        subscription: `projects/${parsed.project_id}/subscriptions/velo-gmail-desktop`,
      });
    }
    await remove(IMPORT_FILE, { baseDir: BaseDirectory.AppData });
    console.info("[push] Imported service-account key");
  } catch (err) {
    console.warn("[push] Key import failed:", err instanceof Error ? err.message : err);
  }
}

async function loadKey(): Promise<ServiceAccountKey | null> {
  const raw = await getSecureSetting(KEY_SETTING);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ServiceAccountKey;
  } catch {
    return null;
  }
}

async function accessToken(key: ServiceAccountKey): Promise<string> {
  if (token && Date.now() < token.expiresAt - 60_000) return token.value;
  const minted = await mintOwnServiceAccountToken(key, SCOPES);
  token = { value: minted.access_token, expiresAt: Date.now() + minted.expires_in * 1000 };
  return token.value;
}

async function readWatchState(): Promise<WatchState> {
  try {
    return JSON.parse((await getSetting(WATCH_SETTING)) ?? "{}") as WatchState;
  } catch {
    return {};
  }
}

/** Start or renew users.watch for every Gmail API account. */
async function renewWatches(config: PushConfig, force = false): Promise<void> {
  const state = await readWatchState();
  const accounts = (await getAllAccounts()).filter((a) => a.is_active && a.provider === "gmail_api");
  accountsByEmail = new Map(accounts.map((a) => [a.email.toLowerCase(), a.id]));
  for (const account of accounts) {
    const prev = state[account.id];
    if (!force && prev && !prev.error && Date.now() - prev.renewedAt < RENEW_MS && prev.expiration > Date.now()) continue;
    try {
      const client = await getGmailClient(account.id);
      const res = await client.request<{ historyId: string; expiration: string }>("/watch", {
        method: "POST",
        body: JSON.stringify({ topicName: config.topic }),
      });
      state[account.id] = { expiration: Number(res.expiration), renewedAt: Date.now() };
    } catch (err) {
      // Typically: this account's OAuth client is in a different Cloud project.
      state[account.id] = { expiration: 0, renewedAt: Date.now(), error: err instanceof Error ? err.message.slice(0, 200) : String(err) };
    }
  }
  await setSetting(WATCH_SETTING, JSON.stringify(state));
}

function decodeData(data: string | undefined): { emailAddress?: string; historyId?: string | number } | null {
  if (!data) return null;
  try {
    const json = atob(data.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(json) as { emailAddress?: string; historyId?: string | number };
  } catch {
    return null;
  }
}

interface PullResponse {
  receivedMessages?: { ackId: string; message: { data?: string } }[];
}

async function pullLoop(config: PushConfig, key: ServiceAccountKey, abort: AbortController): Promise<void> {
  let backoff = 1000;
  while (running && !abort.signal.aborted) {
    try {
      const auth = { Authorization: `Bearer ${await accessToken(key)}`, "Content-Type": "application/json" };
      pushStats.pulls++;
      const res = await fetchWithTimeout(`${PUBSUB}/${config.subscription}:pull`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ maxMessages: 50 }),
        signal: abort.signal,
      }, PULL_TIMEOUT_MS);
      if (!res.ok) throw new Error(`pull ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const body = (await res.json()) as PullResponse;
      const received = body.receivedMessages ?? [];
      if (received.length > 0) {
        const changed = new Set<string>();
        for (const m of received) {
          const email = decodeData(m.message.data)?.emailAddress?.toLowerCase();
          const accountId = email ? accountsByEmail.get(email) : undefined;
          if (accountId) changed.add(accountId);
        }
        pushStats.acks++;
        await fetchWithTimeout(`${PUBSUB}/${config.subscription}:acknowledge`, {
          method: "POST",
          headers: auth,
          body: JSON.stringify({ ackIds: received.map((m) => m.ackId) }),
          signal: abort.signal,
        });
        for (const id of changed) {
          lastNotified.set(id, Date.now());
          onMailboxChanged?.(id);
        }
      }
      backoff = 1000;
    } catch (err) {
      if (abort.signal.aborted) return;
      if (err instanceof Error && /\b(401|403)\b/.test(err.message)) token = null;
      console.warn("[push] Pull failed:", err instanceof Error ? err.message : err);
      await new Promise((r) => setTimeout(r, backoff));
      backoff = Math.min(backoff * 2, 60_000);
    }
  }
}

/**
 * Start push delivery. `onChange` runs for an account whose mailbox changed.
 * Returns false when push isn't configured (polling alone keeps working).
 */
export async function startPush(onChange: (accountId: string) => void): Promise<boolean> {
  stopPush();
  await importKeyFile();
  const [config, key] = await Promise.all([getPushConfig(), loadKey()]);
  if (!config || !key) return false;
  running = true;
  onMailboxChanged = onChange;
  await renewWatches(config);
  renewTimer = setInterval(() => void renewWatches(config), 3600_000);
  aborts = Array.from({ length: PULLERS }, () => new AbortController());
  for (const abort of aborts) void pullLoop(config, key, abort);
  return true;
}

export function stopPush(): void {
  running = false;
  for (const a of aborts) a.abort();
  aborts = [];
  if (renewTimer) clearInterval(renewTimer);
  renewTimer = null;
  onMailboxChanged = null;
}

/** Per-account watch status, for Settings. */
export async function getPushStatus(): Promise<{ configured: boolean; accounts: WatchState }> {
  const [config, key] = await Promise.all([getPushConfig(), loadKey()]);
  return { configured: !!config && !!key, accounts: await readWatchState() };
}
