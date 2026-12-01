vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn() }));
vi.mock("@/services/db/connection", () => ({ getDb: vi.fn() }));
vi.mock("@/services/db/accounts", () => ({ getAllAccounts: vi.fn() }));
vi.mock("@/services/gmail/tokenManager", () => ({ getGmailClient: vi.fn() }));

import { registrableDomain, extractPhotoEntries } from "./avatarService";

describe("avatarService", () => {
  it("reduces sender hosts to their registrable domain", () => {
    expect(registrableDomain("a@mail.stripe.com")).toBe("stripe.com");
    expect(registrableDomain("a@news.bbc.co.uk")).toBe("bbc.co.uk");
    expect(registrableDomain("a@example.org")).toBe("example.org");
    expect(registrableDomain("nope")).toBeNull();
  });

  it("keeps real Google photos and skips default letter tiles", () => {
    const entries = extractPhotoEntries([
      { emailAddresses: [{ value: "Jo@Example.com" }], photos: [{ url: "https://lh3.googleusercontent.com/a/abc=s100" }] },
      { emailAddresses: [{ value: "x@example.com" }], photos: [{ url: "https://lh3.googleusercontent.com/d", default: true }] },
      { emailAddresses: [{ value: "y@example.com" }] },
    ]);
    expect(entries).toEqual([
      { email: "jo@example.com", url: "https://lh3.googleusercontent.com/a/abc=s96-c" },
    ]);
  });
});
