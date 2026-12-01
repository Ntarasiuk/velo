import { getSecureSetting, setSecureSetting } from "@/services/db/settings";

/**
 * Saved Google connections: extra OAuth clients and service-account keys that
 * individual accounts can sign in with, alongside the default client from
 * Settings → Google API.
 */
export type GoogleConnection =
  | { id: string; name: string; kind: "oauth"; clientId: string; clientSecret: string }
  | {
      id: string;
      name: string;
      kind: "service_account";
      clientEmail: string;
      privateKey: string;
      tokenUri?: string;
    };

const SETTING_KEY = "google_connections";

export async function getGoogleConnections(): Promise<GoogleConnection[]> {
  const raw = await getSecureSetting(SETTING_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GoogleConnection[]) : [];
  } catch {
    return [];
  }
}

async function saveGoogleConnections(list: GoogleConnection[]): Promise<void> {
  await setSecureSetting(SETTING_KEY, JSON.stringify(list));
}

export async function addGoogleConnection(conn: GoogleConnection): Promise<void> {
  const list = await getGoogleConnections();
  await saveGoogleConnections([...list, conn]);
}

export async function removeGoogleConnection(id: string): Promise<void> {
  const list = await getGoogleConnections();
  await saveGoogleConnections(list.filter((c) => c.id !== id));
}

interface OAuthClientJson {
  client_id?: string;
  client_secret?: string;
  project_id?: string;
}

/**
 * Parse a credentials JSON downloaded from Google Cloud Console: either an
 * OAuth client ("installed"/"web") or a service-account key.
 */
export function parseGoogleCredentialJson(text: string, name?: string): GoogleConnection {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error("Not valid JSON");
  }
  const id = crypto.randomUUID();

  if (data.type === "service_account") {
    const clientEmail = data.client_email;
    const privateKey = data.private_key;
    if (typeof clientEmail !== "string" || typeof privateKey !== "string") {
      throw new Error("Service account JSON is missing client_email or private_key");
    }
    return {
      id,
      name: name?.trim() || clientEmail,
      kind: "service_account",
      clientEmail,
      privateKey,
      tokenUri: typeof data.token_uri === "string" ? data.token_uri : undefined,
    };
  }

  const client = (data.installed ?? data.web) as OAuthClientJson | undefined;
  if (client?.client_id && client.client_secret) {
    return {
      id,
      name: name?.trim() || client.project_id || client.client_id,
      kind: "oauth",
      clientId: client.client_id,
      clientSecret: client.client_secret,
    };
  }
  throw new Error("Unrecognised file: expected an OAuth client or service account JSON");
}
