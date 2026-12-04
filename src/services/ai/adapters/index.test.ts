import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn() }));

import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { AnthropicTextAdapter } from "@tanstack/ai-anthropic";
import { GeminiTextAdapter } from "@tanstack/ai-gemini";
import { OpenAIChatCompletionsTextAdapter } from "@tanstack/ai-openai";
import { createTextBackend } from "./index";
import { ClaudeCodeTextAdapter } from "./claudeCodeAdapter";
import { createChatClient } from "../chatClient";
import { toAiError } from "../errors";

const mockTauriFetch = vi.mocked(tauriFetch);

function sse(events: Array<{ event?: string; data: unknown }>): Response {
  const body = events
    .map((e) => `${e.event ? `event: ${e.event}\n` : ""}data: ${typeof e.data === "string" ? e.data : JSON.stringify(e.data)}\n\n`)
    .join("");
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function anthropicReply(text: string): Response {
  return sse([
    { event: "message_start", data: { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5", content: [], stop_reason: null, usage: { input_tokens: 5, output_tokens: 0 } } } },
    { event: "content_block_start", data: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } },
    { event: "content_block_delta", data: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } },
    { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
    { event: "message_delta", data: { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } } },
    { event: "message_stop", data: { type: "message_stop" } },
  ]);
}

function chatCompletionsReply(text: string): Response {
  const base = { id: "c1", object: "chat.completion.chunk", created: 1, model: "m" };
  return sse([
    { data: { ...base, choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }] } },
    { data: { ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] } },
    { data: "[DONE]" },
  ]);
}

function requestOf(mock: ReturnType<typeof vi.fn>, call = 0): { url: string; headers: Headers; body: Record<string, unknown> } {
  const [input, init] = mock.mock.calls[call] as [RequestInfo | URL, RequestInit | undefined];
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return {
    url,
    headers: new Headers(init?.headers),
    body: JSON.parse(String(init?.body)) as Record<string, unknown>,
  };
}

describe("createTextBackend", () => {
  it("claude_code uses the custom CLI adapter with no output limit", async () => {
    const backend = await createTextBackend({ provider: "claude_code", model: "haiku" });
    expect(backend.adapter).toBeInstanceOf(ClaudeCodeTextAdapter);
    expect(backend.adapter.model).toBe("haiku");
    expect(backend.outputLimit(1024)).toBeUndefined();
    expect(backend.testNeedsText).toBe(true);
  });

  it("claude uses the TanStack Anthropic adapter with max_tokens", async () => {
    const backend = await createTextBackend({ provider: "claude", apiKey: "sk-ant-test", model: "claude-sonnet-5-5" });
    expect(backend.adapter).toBeInstanceOf(AnthropicTextAdapter);
    expect(backend.adapter.model).toBe("claude-sonnet-5-5");
    expect(backend.outputLimit(1024)).toEqual({ max_tokens: 1024 });
  });

  it("openai uses the TanStack OpenAI Chat Completions adapter", async () => {
    const backend = await createTextBackend({ provider: "openai", apiKey: "sk-test", model: "gpt-4o-mini" });
    expect(backend.adapter).toBeInstanceOf(OpenAIChatCompletionsTextAdapter);
    expect(backend.outputLimit(10)).toEqual({ max_tokens: 10 });
  });

  it("gemini uses the TanStack Gemini adapter and, as before, no output cap", async () => {
    const backend = await createTextBackend({ provider: "gemini", apiKey: "AItest", model: "gemini-2.5-flash" });
    expect(backend.adapter).toBeInstanceOf(GeminiTextAdapter);
    expect(backend.outputLimit(1024)).toBeUndefined();
  });
});

describe("wire requests (fetch stubbed, no real API calls)", () => {
  const browserFetch = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", browserFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("claude: posts one Messages request with the system prompt, user content, model and max_tokens", async () => {
    browserFetch.mockResolvedValue(anthropicReply("Summary."));
    const client = createChatClient(await createTextBackend({ provider: "claude", apiKey: "sk-ant-test", model: "claude-haiku-5-5" }));

    expect(await client.complete({ systemPrompt: "Summarize.", userContent: "Mail body" })).toBe("Summary.");

    expect(browserFetch).toHaveBeenCalledTimes(1);
    const req = requestOf(browserFetch);
    expect(req.url).toContain("https://api.anthropic.com/v1/messages");
    expect(req.headers.get("x-api-key")).toBe("sk-ant-test");
    expect(req.headers.get("anthropic-dangerous-direct-browser-access")).toBe("true");
    expect(req.body.model).toBe("claude-haiku-5-5");
    expect(req.body.max_tokens).toBe(1024);
    expect(JSON.stringify(req.body.system)).toContain("Summarize.");
    expect(JSON.stringify(req.body.messages)).toContain("Mail body");
    // promptCache: "none" — no cache_control markers.
    expect(JSON.stringify(req.body)).not.toContain("cache_control");
    expect(mockTauriFetch).not.toHaveBeenCalled();
  });

  it("claude: a 401 surfaces as AUTH_ERROR", async () => {
    browserFetch.mockImplementation(async () =>
      new Response(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }), {
        status: 401,
        headers: { "content-type": "application/json" },
      }),
    );
    const client = createChatClient(await createTextBackend({ provider: "claude", apiKey: "bad", model: "claude-haiku-5-5" }));

    const err = await client.complete({ systemPrompt: "s", userContent: "u" }).catch((e: unknown) => e);
    const aiErr = toAiError(err);
    expect(aiErr.code).toBe("AUTH_ERROR");
    expect(aiErr.message).toBe("Invalid API key");
    expect(String((err as Error).message)).not.toContain("bad");
  });

  it("ollama: goes through the Tauri HTTP plugin to {server}/v1/chat/completions", async () => {
    mockTauriFetch.mockResolvedValue(chatCompletionsReply("Local reply"));
    const client = createChatClient(
      await createTextBackend({ provider: "ollama", serverUrl: "http://localhost:11434///", model: "llama3.2" }),
    );

    expect(await client.complete({ systemPrompt: "sys", userContent: "hi", maxTokens: 2048 })).toBe("Local reply");

    expect(browserFetch).not.toHaveBeenCalled();
    const req = requestOf(mockTauriFetch);
    expect(req.url).toBe("http://localhost:11434/v1/chat/completions");
    expect(req.body.model).toBe("llama3.2");
    expect(req.body.max_tokens).toBe(2048);
    expect(req.body.messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "hi" },
    ]);
  });

  it("copilot: calls GitHub Models with the API version header", async () => {
    browserFetch.mockResolvedValue(chatCompletionsReply("Hello!"));
    const client = createChatClient(await createTextBackend({ provider: "copilot", apiKey: "ghp_test123", model: "openai/gpt-4o-mini" }));

    expect(await client.complete({ systemPrompt: "You are helpful", userContent: "Hi" })).toBe("Hello!");

    const req = requestOf(browserFetch);
    expect(req.url).toBe("https://models.github.ai/inference/chat/completions");
    expect(req.headers.get("authorization")).toBe("Bearer ghp_test123");
    expect(req.headers.get("x-github-api-version")).toBe("2022-11-28");
    expect(req.body.model).toBe("openai/gpt-4o-mini");
    expect(req.body.max_tokens).toBe(1024);
  });

  it("openai: calls Chat Completions with the key and max_tokens", async () => {
    browserFetch.mockResolvedValue(chatCompletionsReply("Hi"));
    const client = createChatClient(await createTextBackend({ provider: "openai", apiKey: "sk-test", model: "gpt-4o-mini" }));

    expect(await client.complete({ systemPrompt: "s", userContent: "u" })).toBe("Hi");

    const req = requestOf(browserFetch);
    expect(req.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(req.headers.get("authorization")).toBe("Bearer sk-test");
    expect(req.body.model).toBe("gpt-4o-mini");
    expect(req.body.max_tokens).toBe(1024);
  });

  it("testConnection is false when the server is unreachable", async () => {
    mockTauriFetch.mockRejectedValue(new TypeError("Connection refused"));
    const client = createChatClient(await createTextBackend({ provider: "ollama", serverUrl: "http://localhost:11434", model: "llama3.2" }));
    expect(await client.testConnection()).toBe(false);
  });
});
