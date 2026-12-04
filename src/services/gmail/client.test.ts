import { describe, it, expect, vi, beforeEach } from "vitest";
import { GmailClient } from "./client";
import { createMockFetchResponse } from "@/test/mocks";

// Mock dependencies so the constructor works
vi.mock("./auth", () => ({
  refreshAccessToken: vi.fn(),
}));

vi.mock("../db/connection", () => ({
  getDb: vi.fn().mockResolvedValue({ execute: vi.fn(), select: vi.fn() }),
}));

vi.mock("@/utils/crypto", () => ({
  encryptValue: vi.fn().mockResolvedValue("encrypted"),
}));

vi.mock("@/utils/timestamp", () => ({
  getCurrentUnixTimestamp: () => 1000,
}));

const acquireCallSlots = vi.fn(async (_accountId: string, _count: number) => {});
vi.mock("../gmailPacing", () => ({
  acquireCallSlots: (accountId: string, count: number) => acquireCallSlots(accountId, count),
}));

describe("GmailClient.request", () => {
  let client: GmailClient;

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    client = new GmailClient("acc-1", "client-id", {
      accessToken: "test-token",
      refreshToken: "refresh-token",
      expiresAt: 9999999999, // far future so no refresh needed
    });
  });

  it("should handle 204 No Content responses without JSON parse error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      createMockFetchResponse({ status: 204 }),
    ));

    const result = await client.request("/drafts/draft-1", { method: "DELETE" });
    expect(result).toBeUndefined();
  });

  it("should parse JSON for normal 200 responses", async () => {
    const mockData = { id: "draft-1", message: { id: "msg-1" } };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      createMockFetchResponse({ status: 200, data: mockData }),
    ));

    const result = await client.request("/drafts");
    expect(result).toEqual(mockData);
  });

  it("should throw on non-ok responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      createMockFetchResponse({ status: 404, text: "Not Found" }),
    ));

    await expect(client.request("/drafts/bad-id")).rejects.toThrow("Gmail API error: 404 Not Found");
  });

  it("should retry on 429 and succeed", async () => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce(
        createMockFetchResponse({ status: 429, text: "Rate Limit Exceeded", headers: { "Retry-After": "0" } }),
      )
      .mockResolvedValueOnce(
        createMockFetchResponse({ status: 200, data: { id: "success" } }),
      );
    vi.stubGlobal("fetch", mockFetch);

    const result = await client.request("/threads/t1");
    expect(result).toEqual({ id: "success" });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("should respect Retry-After header on 429", async () => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce(
        createMockFetchResponse({ status: 429, text: "Rate Limit Exceeded", headers: { "Retry-After": "1" } }),
      )
      .mockResolvedValueOnce(
        createMockFetchResponse({ status: 200, data: { id: "ok" } }),
      );
    vi.stubGlobal("fetch", mockFetch);

    const start = Date.now();
    await client.request("/threads/t1");
    const elapsed = Date.now() - start;

    expect(elapsed).toBeGreaterThanOrEqual(900); // ~1s with some tolerance
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("should throw after max 429 retries exceeded", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      createMockFetchResponse({ status: 429, text: "Rate Limit Exceeded", headers: { "Retry-After": "0" } }),
    );
    vi.stubGlobal("fetch", mockFetch);

    await expect(client.request("/threads/t1")).rejects.toThrow("Gmail API error: 429 Rate Limit Exceeded");
    expect(mockFetch).toHaveBeenCalledTimes(3); // 3 attempts total
  });

  it("should use exponential backoff when no Retry-After header", async () => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce(
        createMockFetchResponse({ status: 429, text: "Rate Limit Exceeded" }),
      )
      .mockResolvedValueOnce(
        createMockFetchResponse({ status: 200, data: { id: "ok" } }),
      );
    vi.stubGlobal("fetch", mockFetch);

    const start = Date.now();
    await client.request("/threads/t1");
    const elapsed = Date.now() - start;

    // First backoff = 1000ms (INITIAL_BACKOFF_MS * 2^0)
    expect(elapsed).toBeGreaterThanOrEqual(900);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("should handle 429 after 401 token refresh", async () => {
    const { refreshAccessToken } = await import("./auth");
    vi.mocked(refreshAccessToken).mockResolvedValue({
      access_token: "new-token",
      expires_in: 3600,
      token_type: "Bearer",
      scope: "https://mail.google.com/",
    });

    const mockFetch = vi.fn()
      // Initial request returns 401
      .mockResolvedValueOnce(
        createMockFetchResponse({ status: 401, text: "Unauthorized" }),
      )
      // Post-refresh retry returns 429, then succeeds
      .mockResolvedValueOnce(
        createMockFetchResponse({ status: 429, text: "Rate Limit Exceeded", headers: { "Retry-After": "0" } }),
      )
      .mockResolvedValueOnce(
        createMockFetchResponse({ status: 200, data: { id: "after-429" } }),
      );
    vi.stubGlobal("fetch", mockFetch);

    const result = await client.request("/threads/t1");
    expect(result).toEqual({ id: "after-429" });
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });
});

/** Inner calls of a batch request body: "METHOD /path-after-users/me". */
function innerCalls(body: string): string[] {
  return [...body.matchAll(/^(GET|POST|PUT|PATCH|DELETE) \/gmail\/v1\/users\/me(\S+)/gm)].map((m) => `${m[1]} ${m[2]}`);
}

/** Fake batch endpoint: answers each inner call with [status, body]. */
function batchServer(answer: (call: string, attempt: number) => [number, unknown?]) {
  const seen = new Map<string, number>();
  return vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe("https://gmail.googleapis.com/batch/gmail/v1");
    const calls = innerCalls(String(init.body));
    let text = "";
    calls.forEach((call, i) => {
      const attempt = (seen.get(call) ?? 0) + 1;
      seen.set(call, attempt);
      const [status, body] = answer(call, attempt);
      text += `--resp\r\nContent-Type: application/http\r\nContent-ID: <response-item-${i}>\r\n\r\n`;
      text += `HTTP/1.1 ${status} X\r\nContent-Type: application/json\r\n\r\n${body === undefined ? "" : JSON.stringify(body)}\r\n`;
    });
    text += "--resp--\r\n";
    return createMockFetchResponse({ status: 200, text, headers: { "Content-Type": "multipart/mixed; boundary=resp" } });
  });
}

describe("GmailClient.batch", () => {
  let client: GmailClient;

  beforeEach(() => {
    acquireCallSlots.mockClear();
    GmailClient.retryBaseMs = 0;
    client = new GmailClient("acc-1", "client-id", {
      accessToken: "test-token",
      refreshToken: "refresh-token",
      expiresAt: 9999999999,
    });
  });
  afterEach(() => {
    GmailClient.retryBaseMs = 1000;
    vi.unstubAllGlobals();
  });

  it("sends at most 50 calls per request, counts each against the account budget, and keeps call order", async () => {
    const fetchMock = batchServer((call) => [200, { call }]);
    vi.stubGlobal("fetch", fetchMock);
    const calls = Array.from({ length: 120 }, (_, i) => ({ method: "GET" as const, path: `/threads/t${i}?format=full` }));
    const parts = await client.batch<{ call: string }>(calls);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.map((c) => innerCalls(String((c[1] as RequestInit).body)).length)).toEqual([50, 50, 20]);
    expect(acquireCallSlots.mock.calls.map((c) => c[1])).toEqual([50, 50, 20]);
    expect(parts.map((p) => p.body?.call)).toEqual(calls.map((c) => `GET ${c.path}`));
    const headers = (fetchMock.mock.calls[0]![1] as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test-token");
    expect(headers["Content-Type"]).toMatch(/^multipart\/mixed; boundary=batch_velo_/);
  });

  it("retries only the calls that hit rate limits or server errors, and returns final errors per call", async () => {
    const fetchMock = batchServer((call, attempt) => {
      if (call.includes("t1")) return attempt === 1 ? [429, { error: { code: 429 } }] : [200, { id: "t1" }];
      if (call.includes("t2")) return attempt < 3 ? [503, {}] : [200, { id: "t2" }];
      if (call.includes("t3")) return [404, { error: { code: 404, message: "Not Found" } }];
      if (call.includes("t4")) return [403, { error: { errors: [{ reason: "userRateLimitExceeded" }] } }];
      return [200, { id: "t0" }];
    });
    vi.stubGlobal("fetch", fetchMock);
    const parts = await client.batch(["t0", "t1", "t2", "t3", "t4"].map((id) => ({ method: "GET" as const, path: `/threads/${id}` })));

    expect(parts.map((p) => p.status)).toEqual([200, 200, 200, 404, 403]);
    // Attempt 1: all five. 2: t1, t2, t4. 3: t2, t4. 4 (last): t4.
    expect(fetchMock.mock.calls.map((c) => innerCalls(String((c[1] as RequestInit).body)).length)).toEqual([5, 3, 2, 1]);
    expect(parts[3]!.text).toContain("Not Found");
  });

  it("retries a whole batch that failed outright, and refreshes the token on 401", async () => {
    const { refreshAccessToken } = await import("./auth");
    vi.mocked(refreshAccessToken).mockResolvedValue({ access_token: "fresh", expires_in: 3600, token_type: "Bearer", scope: "" });
    const server = batchServer(() => [200, {}]);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(createMockFetchResponse({ status: 401, text: "Unauthorized" }))
      .mockResolvedValueOnce(createMockFetchResponse({ status: 503, text: "Backend Error" }))
      .mockRejectedValueOnce(new Error("Failed to fetch"))
      .mockImplementation(server);
    vi.stubGlobal("fetch", fetchMock);

    const parts = await client.batch([{ method: "POST", path: "/threads/t1/modify", body: { removeLabelIds: ["INBOX"] } }]);
    expect(parts[0]!.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(((fetchMock.mock.calls[1]![1] as RequestInit).headers as Record<string, string>).Authorization).toBe("Bearer fresh");
    expect(String((fetchMock.mock.calls[3]![1] as RequestInit).body)).toContain('{"removeLabelIds":["INBOX"]}');
  });

  it("gives up after a non-retryable whole-batch error", async () => {
    const fetchMock = vi.fn().mockResolvedValue(createMockFetchResponse({ status: 400, text: "Bad Request" }));
    vi.stubGlobal("fetch", fetchMock);
    const parts = await client.batch([{ method: "GET", path: "/threads/t1" }, { method: "GET", path: "/threads/t2" }]);
    expect(parts.map((p) => p.status)).toEqual([400, 400]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("GmailClient.batchModifyMessages", () => {
  let client: GmailClient;
  beforeEach(() => {
    acquireCallSlots.mockClear();
    client = new GmailClient("acc-1", "client-id", { accessToken: "t", refreshToken: "r", expiresAt: 9999999999 });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("splits 2,500 ids into three calls of at most 1,000", async () => {
    const fetchMock = vi.fn().mockResolvedValue(createMockFetchResponse({ status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const ids = Array.from({ length: 2500 }, (_, i) => `m${i}`);
    const progress = vi.fn();
    await client.batchModifyMessages(ids, [], ["UNREAD"], progress);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const bodies = fetchMock.mock.calls.map((c) => JSON.parse(String((c[1] as RequestInit).body)) as { ids: string[]; removeLabelIds: string[]; addLabelIds?: string[] });
    expect(bodies.map((b) => b.ids.length)).toEqual([1000, 1000, 500]);
    expect(bodies.flatMap((b) => b.ids)).toEqual(ids);
    expect(bodies[0]!.removeLabelIds).toEqual(["UNREAD"]);
    expect(bodies[0]!.addLabelIds).toBeUndefined();
    expect(fetchMock.mock.calls[0]![0]).toBe("https://www.googleapis.com/gmail/v1/users/me/messages/batchModify");
    expect(progress.mock.calls).toEqual([[1000, 2500], [2000, 2500], [2500, 2500]]);
    expect(acquireCallSlots).toHaveBeenCalledTimes(3);
  });

  it("throws when a call fails for good", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(createMockFetchResponse({ status: 400, text: "Invalid id" })));
    await expect(client.batchModifyMessages(["x"], ["TRASH"], ["INBOX"])).rejects.toThrow("400");
  });
});
