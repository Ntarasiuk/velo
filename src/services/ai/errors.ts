export type AiErrorCode =
  | "NOT_CONFIGURED"
  | "AUTH_ERROR"
  | "RATE_LIMITED"
  | "NETWORK_ERROR";

export class AiError extends Error {
  code: AiErrorCode;

  constructor(code: AiErrorCode, message: string) {
    super(message);
    this.name = "AiError";
    this.code = code;
  }
}

/**
 * Maps a provider failure onto an AiError. TanStack AI rethrows a run error
 * as an Error whose `message` is the provider's text and whose `code` is the
 * provider code or HTTP status.
 */
export function toAiError(err: unknown): AiError {
  if (err instanceof AiError) return err;
  const message = err instanceof Error ? err.message : String(err);
  const code = typeof err === "object" && err !== null && "code" in err ? String(err.code) : "";
  if (code === "401" || message.includes("401") || message.includes("authentication")) {
    return new AiError("AUTH_ERROR", "Invalid API key");
  }
  if (code === "429" || message.includes("429") || message.includes("rate")) {
    return new AiError("RATE_LIMITED", "Rate limited — please try again shortly");
  }
  return new AiError("NETWORK_ERROR", message);
}
