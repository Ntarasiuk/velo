import { boundaryOf, buildBatchBody, isRetryableStatus, parseBatchResponse, retryDelayMs } from "./batch";

describe("buildBatchBody", () => {
  it("writes one application/http part per call with ids, inner paths and JSON bodies", () => {
    const body = buildBatchBody(
      [
        { method: "GET", path: "/threads/t1?format=full" },
        { method: "POST", path: "/threads/t2/modify", body: { removeLabelIds: ["INBOX"] } },
      ],
      "BOUND",
    );
    expect(body).toBe(
      "--BOUND\r\nContent-Type: application/http\r\nContent-ID: <item-0>\r\n\r\n" +
        "GET /gmail/v1/users/me/threads/t1?format=full\r\n\r\n" +
        "--BOUND\r\nContent-Type: application/http\r\nContent-ID: <item-1>\r\n\r\n" +
        "POST /gmail/v1/users/me/threads/t2/modify\r\nContent-Type: application/json\r\n\r\n" +
        '{"removeLabelIds":["INBOX"]}\r\n' +
        "--BOUND--\r\n",
    );
  });
});

/** A batch response the way Google formats it. */
function response(boundary: string, parts: { id?: string; status: string; body?: string; headers?: string[] }[]) {
  let out = "";
  for (const p of parts) {
    out += `--${boundary}\r\nContent-Type: application/http\r\n`;
    if (p.id) out += `Content-ID: <${p.id}>\r\n`;
    out += `\r\nHTTP/1.1 ${p.status}\r\nContent-Type: application/json; charset=UTF-8\r\n`;
    for (const h of p.headers ?? []) out += `${h}\r\n`;
    out += `\r\n${p.body ?? ""}\r\n`;
  }
  return `${out}--${boundary}--\r\n`;
}

describe("parseBatchResponse", () => {
  it("reads the boundary from the Content-Type header", () => {
    expect(boundaryOf("multipart/mixed; boundary=batch_abc")).toBe("batch_abc");
    expect(boundaryOf('multipart/mixed; boundary="q u"')).toBe("q u");
    expect(boundaryOf("application/json")).toBeNull();
  });

  it("returns each call's status and JSON body, matched by Content-ID even when out of order", () => {
    const text = response("batch_x", [
      { id: "response-item-1", status: "404 Not Found", body: '{"error":{"code":404,"message":"Not Found"}}' },
      { id: "response-item-0", status: "200 OK", body: '{"id":"t1","messages":[{"id":"m1"}]}' },
      { id: "response-item-2", status: "429 Too Many Requests", headers: ["Retry-After: 3"], body: '{"error":{"code":429}}' },
    ]);
    const parts = parseBatchResponse<{ id: string }>(text, "multipart/mixed; boundary=batch_x", 3);
    expect(parts.map((p) => p.status)).toEqual([200, 404, 429]);
    expect(parts[0]!.body).toEqual({ id: "t1", messages: [{ id: "m1" }] });
    expect(parts[1]!.text).toContain("Not Found");
    expect(parts[2]!.headers["retry-after"]).toBe("3");
  });

  it("falls back to part order without Content-IDs, finds the boundary in the body, and handles empty bodies", () => {
    const text = response("b", [{ status: "204 No Content" }, { status: "200 OK", body: "{}" }]);
    const parts = parseBatchResponse(text, null, 2);
    expect(parts.map((p) => p.status)).toEqual([204, 200]);
    expect(parts[0]!.body).toBeUndefined();
    expect(parts[1]!.body).toEqual({});
  });

  it("gives status 0 to calls the response left out", () => {
    const text = response("b", [{ id: "response-item-0", status: "200 OK", body: "{}" }]);
    expect(parseBatchResponse(text, "multipart/mixed; boundary=b", 2).map((p) => p.status)).toEqual([200, 0]);
    expect(parseBatchResponse("garbage", "text/html", 1)[0]!.status).toBe(0);
  });

  it("copes with LF-only line endings", () => {
    const text = response("b", [{ id: "response-item-0", status: "200 OK", body: '{"a":1}' }]).replace(/\r\n/g, "\n");
    expect(parseBatchResponse(text, "multipart/mixed; boundary=b", 1)[0]).toMatchObject({ status: 200, body: { a: 1 } });
  });
});

describe("retry rules", () => {
  it("retries rate limits and server errors only", () => {
    expect([429, 500, 503, 0].every((s) => isRetryableStatus(s))).toBe(true);
    expect(isRetryableStatus(403, '{"error":{"errors":[{"reason":"userRateLimitExceeded"}]}}')).toBe(true);
    expect(isRetryableStatus(403, '{"error":{"errors":[{"reason":"insufficientPermissions"}]}}')).toBe(false);
    expect([400, 401, 404].some((s) => isRetryableStatus(s))).toBe(false);
  });

  it("backs off exponentially and honours Retry-After", () => {
    expect(retryDelayMs(1, 1000)).toBeGreaterThanOrEqual(1000);
    expect(retryDelayMs(3, 1000)).toBeGreaterThanOrEqual(4000);
    expect(retryDelayMs(3, 1000, "2")).toBe(2000);
    expect(retryDelayMs(1, 1000, "600")).toBe(32_000);
  });
});
