import { chat } from "@tanstack/ai";
import type { AiCompletionRequest, AiProviderClient } from "./types";
import type { TextBackend } from "./adapters";

const DEFAULT_MAX_TOKENS = 1024;
const TEST_REQUEST: AiCompletionRequest = {
  systemPrompt: "Reply with the single word: ok",
  userContent: "ping",
  maxTokens: 10,
};

/**
 * One non-streaming completion through TanStack AI. Rejects with the
 * provider's error when the run ends in `RUN_ERROR`.
 */
export async function completeWith(backend: TextBackend, req: AiCompletionRequest): Promise<string> {
  const { text } = await chat({
    adapter: backend.adapter,
    systemPrompts: req.systemPrompt ? [req.systemPrompt] : [],
    messages: [{ role: "user", content: req.userContent }],
    // Every call is a one-off: no conversation to thread or cache.
    threadId: crypto.randomUUID(),
    promptCache: "none",
    modelOptions: backend.outputLimit(req.maxTokens ?? DEFAULT_MAX_TOKENS),
    // Callers turn failures into AiError; TanStack's console logging adds nothing.
    debug: false,
    stream: false,
  });
  return text;
}

/** Velo's provider client interface, backed by a TanStack AI adapter. */
export function createChatClient(backend: TextBackend): AiProviderClient {
  return {
    complete: (req) => completeWith(backend, req),
    async testConnection() {
      try {
        const text = await completeWith(backend, TEST_REQUEST);
        return backend.testNeedsText ? text.length > 0 : true;
      } catch {
        return false;
      }
    },
  };
}
