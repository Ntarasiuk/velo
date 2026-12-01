/**
 * Sender avatars from free sources, cached locally as data URLs.
 *
 * Lookup order for an address:
 *   1. Google profile photo (People API index built from the signed-in
 *      Gmail accounts' contacts, "other contacts" and Workspace directory)
 *   2. Gravatar
 *   3. BIMI brand logo published in the sender domain's DNS
 *   4. Website favicon of the sender's domain (skipped for freemail domains)
 *
 * Misses are cached too, so each address is looked up at most once a week.
 */
import { fetch } from "@tauri-apps/plugin-http";
import { getDb } from "@/services/db/connection";
import { getAllAccounts } from "@/services/db/accounts";
import { getGmailClient } from "@/services/gmail/tokenManager";
import { normalizeEmail } from "@/utils/emailUtils";
import { getGravatarUrl } from "./gravatar";

const MISS_TTL_SECONDS = 7 * 24 * 3600;
const MAX_IMAGE_BYTES = 200 * 1024;
const MAX_CONCURRENT = 4;
const PEOPLE_API = "https://people.googleapis.com/v1";
const PEOPLE_SYNC_INTERVAL_SECONDS = 24 * 3600;
const PEOPLE_MAX_PAGES = 20;

const FREEMAIL = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "outlook.com", "hotmail.com",
  "live.com", "msn.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me",
  "protonmail.com", "pm.me", "gmx.com", "gmx.net", "mail.com", "zoho.com", "fastmail.com",
  "hey.com", "yandex.com", "yandex.ru", "qq.com", "163.com", "comcast.net", "att.net",
  "verizon.net", "sbcglobal.net",
]);
const TWO_PART_TLDS = new Set(["co.uk", "com.au", "co.nz", "co.jp", "com.br", "co.in", "org.uk", "ac.uk", "com.mx", "co.za"]);

interface CacheRow {
  email: string;
  remote_url: string | null;
  data_url: string | null;
  source: string | null;
  fetched_at: number | null;
}

/** Resolved avatars for this session: data URL, or null for a known miss. */
const memory = new Map<string, string | null>();
const inFlight = new Map<string, Promise<string | null>>();
const listeners = new Map<string, Set<(url: string | null) => void>>();

let active = 0;
const waiting: (() => void)[] = [];

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

function now(): number {
  return Math.floor(Date.now() / 1000);
}

export function registrableDomain(email: string): string | null {
  const host = email.split("@")[1]?.toLowerCase();
  if (!host || !host.includes(".")) return null;
  const labels = host.split(".");
  const lastTwo = labels.slice(-2).join(".");
  return TWO_PART_TLDS.has(lastTwo) && labels.length >= 3 ? labels.slice(-3).join(".") : lastTwo;
}

async function fetchAsDataUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { method: "GET" });
    if (!response.ok) return null;
    const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim();
    if (!type.startsWith("image/")) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) return null;
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return `data:${type};base64,${btoa(binary)}`;
  } catch {
    return null;
  }
}

/** BIMI: brands publish a logo URL in a `default._bimi.<domain>` TXT record. */
async function lookupBimiLogoUrl(domain: string): Promise<string | null> {
  try {
    const response = await fetch(
      `https://dns.google/resolve?name=default._bimi.${encodeURIComponent(domain)}&type=TXT`,
      { method: "GET" },
    );
    if (!response.ok) return null;
    const body = (await response.json()) as { Answer?: { data?: string }[] };
    for (const answer of body.Answer ?? []) {
      const match = /(?:^|;)\s*l=([^;"\s]+)/i.exec((answer.data ?? "").replace(/"\s*"/g, "").replace(/"/g, ""));
      if (match?.[1]?.startsWith("https://")) return match[1];
    }
  } catch {
    // DNS lookup failed — treat as no logo
  }
  return null;
}

async function resolveFromNetwork(email: string, remoteUrl: string | null): Promise<{ dataUrl: string; source: string } | null> {
  if (remoteUrl) {
    const dataUrl = await fetchAsDataUrl(remoteUrl);
    if (dataUrl) return { dataUrl, source: "google" };
  }

  const gravatar = await fetchAsDataUrl(getGravatarUrl(email));
  if (gravatar) return { dataUrl: gravatar, source: "gravatar" };

  const domain = registrableDomain(email);
  if (!domain || FREEMAIL.has(domain)) return null;

  const bimiUrl = await lookupBimiLogoUrl(domain);
  if (bimiUrl) {
    const bimi = await fetchAsDataUrl(bimiUrl);
    if (bimi) return { dataUrl: bimi, source: "bimi" };
  }

  const favicon = await fetchAsDataUrl(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`);
  if (favicon) return { dataUrl: favicon, source: "favicon" };

  return null;
}

async function readRow(email: string): Promise<CacheRow | null> {
  const db = await getDb();
  const rows = await db.select<CacheRow[]>(
    "SELECT email, remote_url, data_url, source, fetched_at FROM avatar_cache WHERE email = $1",
    [email],
  );
  return rows[0] ?? null;
}

async function resolve(email: string): Promise<string | null> {
  const row = await readRow(email);
  if (row?.data_url) return row.data_url;
  if (row?.fetched_at && now() - row.fetched_at < MISS_TTL_SECONDS) return null;

  const found = await withSlot(() => resolveFromNetwork(email, row?.remote_url ?? null));
  const db = await getDb();
  await db.execute(
    `INSERT INTO avatar_cache (email, data_url, source, fetched_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT(email) DO UPDATE SET data_url = $2, source = $3, fetched_at = $4`,
    [email, found?.dataUrl ?? null, found?.source ?? null, now()],
  );
  return found?.dataUrl ?? null;
}

/** Avatar already resolved this session; undefined when not looked up yet. */
export function getCachedAvatar(email: string | null | undefined): string | null | undefined {
  if (!email) return null;
  return memory.get(normalizeEmail(email));
}

export function getAvatar(rawEmail: string): Promise<string | null> {
  const email = normalizeEmail(rawEmail);
  if (memory.has(email)) return Promise.resolve(memory.get(email) ?? null);
  let pending = inFlight.get(email);
  if (!pending) {
    pending = resolve(email)
      .catch(() => null)
      .then((url) => {
        memory.set(email, url);
        inFlight.delete(email);
        listeners.get(email)?.forEach((fn) => fn(url));
        return url;
      });
    inFlight.set(email, pending);
  }
  return pending;
}

/** Subscribe to the avatar for an address (fires once resolved). */
export function subscribeAvatar(rawEmail: string, fn: (url: string | null) => void): () => void {
  const email = normalizeEmail(rawEmail);
  let set = listeners.get(email);
  if (!set) listeners.set(email, (set = new Set()));
  set.add(fn);
  return () => {
    set.delete(fn);
    if (set.size === 0) listeners.delete(email);
  };
}

// ---------------------------------------------------------------------------
// Google profile photos (People API)
// ---------------------------------------------------------------------------

interface PeoplePerson {
  emailAddresses?: { value?: string }[];
  photos?: { url?: string; default?: boolean }[];
}
interface PeoplePage {
  connections?: PeoplePerson[];
  otherContacts?: PeoplePerson[];
  people?: PeoplePerson[];
  nextPageToken?: string;
}

const PEOPLE_ENDPOINTS: { path: string; key: keyof Omit<PeoplePage, "nextPageToken"> }[] = [
  { path: "/people/me/connections?personFields=emailAddresses,photos&pageSize=1000", key: "connections" },
  {
    path: "/otherContacts?readMask=emailAddresses,photos&sources=READ_SOURCE_TYPE_CONTACT&sources=READ_SOURCE_TYPE_PROFILE&pageSize=1000",
    key: "otherContacts",
  },
  {
    path: "/people:listDirectoryPeople?readMask=emailAddresses,photos&sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE&pageSize=1000",
    key: "people",
  },
];

export function extractPhotoEntries(people: PeoplePerson[]): { email: string; url: string }[] {
  const out: { email: string; url: string }[] = [];
  for (const person of people) {
    // Google returns a generated letter tile as a "default" photo — not a real avatar.
    const photo = person.photos?.find((p) => p.url && !p.default);
    if (!photo?.url) continue;
    const url = photo.url.replace(/=s\d+(-[a-z]+)*$/, "") + "=s96-c";
    for (const address of person.emailAddresses ?? []) {
      if (address.value?.includes("@")) out.push({ email: normalizeEmail(address.value), url });
    }
  }
  return out;
}

/**
 * Index Google profile photos for everyone the signed-in Gmail accounts know.
 * Needs the contacts scopes; accounts signed in before those were requested
 * simply get skipped until they are re-authorised.
 */
export async function syncGooglePhotoIndex(): Promise<void> {
  const db = await getDb();
  const last = await db.select<{ value: string }[]>(
    "SELECT value FROM settings WHERE key = 'avatar_people_synced_at'",
  );
  if (last[0] && now() - Number(last[0].value) < PEOPLE_SYNC_INTERVAL_SECONDS) return;

  const accounts = (await getAllAccounts()).filter(
    (a) => a.is_active && a.provider === "gmail_api" && a.auth_method !== "service_account",
  );
  let indexed = 0;
  for (const account of accounts) {
    for (const endpoint of PEOPLE_ENDPOINTS) {
      try {
        const client = await getGmailClient(account.id);
        let pageToken: string | undefined;
        for (let page = 0; page < PEOPLE_MAX_PAGES; page++) {
          const url = `${PEOPLE_API}${endpoint.path}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
          const body = await client.request<PeoplePage>(url);
          for (const entry of extractPhotoEntries(body[endpoint.key] ?? [])) {
            // A fresh photo URL invalidates an earlier miss or stale image.
            await db.execute(
              `INSERT INTO avatar_cache (email, remote_url) VALUES ($1, $2)
               ON CONFLICT(email) DO UPDATE SET
                 data_url = CASE WHEN avatar_cache.remote_url IS $2 THEN avatar_cache.data_url ELSE NULL END,
                 fetched_at = CASE WHEN avatar_cache.remote_url IS $2 THEN avatar_cache.fetched_at ELSE NULL END,
                 remote_url = $2`,
              [entry.email, entry.url],
            );
            memory.delete(entry.email);
            indexed++;
          }
          pageToken = body.nextPageToken;
          if (!pageToken) break;
        }
      } catch {
        // Missing scope, API disabled, or not a Workspace account — skip this source.
      }
    }
  }
  if (accounts.length > 0) {
    await db.execute(
      "INSERT INTO settings (key, value) VALUES ('avatar_people_synced_at', $1) ON CONFLICT(key) DO UPDATE SET value = $1",
      [String(now())],
    );
  }
  console.log(`[avatars] indexed ${indexed} Google profile photos`);
}
