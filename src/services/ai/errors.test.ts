import { describe, it, expect } from "vitest";
import { AiError, toAiError } from "./errors";

describe("toAiError", () => {
  it("passes an AiError through", () => {
    const err = new AiError("NOT_CONFIGURED", "claude API key not configured");
    expect(toAiError(err)).toBe(err);
  });

  it("maps a 401 status code or authentication text to AUTH_ERROR", () => {
    expect(toAiError(Object.assign(new Error("Unauthorized"), { code: "401" })).code).toBe("AUTH_ERROR");
    expect(toAiError(new Error("authentication_error: invalid x-api-key")).code).toBe("AUTH_ERROR");
  });

  it("maps a 429 status code or rate text to RATE_LIMITED", () => {
    expect(toAiError(Object.assign(new Error("Too many requests"), { code: "429" })).code).toBe("RATE_LIMITED");
    expect(toAiError(new Error("rate_limit_error")).code).toBe("RATE_LIMITED");
  });

  it("maps anything else to NETWORK_ERROR with the original message", () => {
    const err = toAiError("Claude Code CLI timed out");
    expect(err.code).toBe("NETWORK_ERROR");
    expect(err.message).toBe("Claude Code CLI timed out");
  });
});
