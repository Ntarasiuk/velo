import { signServiceAccountJwt, mintServiceAccountToken } from "./serviceAccount";
import { parseGoogleCredentialJson } from "./connections";

vi.mock("@/services/db/settings", () => ({
  getSecureSetting: vi.fn(),
  setSecureSetting: vi.fn(),
}));

async function makeKey() {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  let bin = "";
  for (const b of der) bin += String.fromCharCode(b);
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(bin).replace(/(.{64})/g, "$1\n")}\n-----END PRIVATE KEY-----\n`;
  return { pem, publicKey: pair.publicKey };
}

function fromB64Url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

describe("service account auth", () => {
  it("signs a verifiable RS256 JWT impersonating the mailbox", async () => {
    const { pem, publicKey } = await makeKey();
    const jwt = await signServiceAccountJwt(
      { clientEmail: "sa@proj.iam.gserviceaccount.com", privateKey: pem },
      "user@example.com",
      ["scope-a", "scope-b"],
      1000,
    );
    const [h, c, sig] = jwt.split(".") as [string, string, string];
    const claims = JSON.parse(new TextDecoder().decode(fromB64Url(c)));
    expect(claims).toMatchObject({
      iss: "sa@proj.iam.gserviceaccount.com",
      sub: "user@example.com",
      scope: "scope-a scope-b",
      aud: "https://oauth2.googleapis.com/token",
      iat: 1000,
      exp: 4600,
    });
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      publicKey,
      fromB64Url(sig) as unknown as BufferSource,
      new TextEncoder().encode(`${h}.${c}`) as unknown as BufferSource,
    );
    expect(ok).toBe(true);
  });

  it("falls back to fewer scopes when delegation rejects the full set", async () => {
    const { pem } = await makeKey();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"error":"unauthorized_client"}', { status: 401 }))
      .mockResolvedValueOnce(new Response('{"access_token":"tok","expires_in":3599}', { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const token = await mintServiceAccountToken(
      { clientEmail: "sa2@proj.iam.gserviceaccount.com", privateKey: pem },
      "user@example.com",
    );
    expect(token.access_token).toBe("tok");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});

describe("parseGoogleCredentialJson", () => {
  it("parses an installed OAuth client", () => {
    const c = parseGoogleCredentialJson(
      JSON.stringify({ installed: { client_id: "id", client_secret: "sec", project_id: "proj" } }),
    );
    expect(c).toMatchObject({ kind: "oauth", clientId: "id", clientSecret: "sec", name: "proj" });
  });

  it("parses a service account key", () => {
    const c = parseGoogleCredentialJson(
      JSON.stringify({ type: "service_account", client_email: "sa@x", private_key: "pem" }),
    );
    expect(c).toMatchObject({ kind: "service_account", clientEmail: "sa@x", name: "sa@x" });
  });

  it("rejects unknown files", () => {
    expect(() => parseGoogleCredentialJson("{}")).toThrow();
  });
});
