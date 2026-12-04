import type { AnyTextAdapter } from "@tanstack/ai";
import type { createAnthropicChat } from "@tanstack/ai-anthropic";
import type { createGeminiChat } from "@tanstack/ai-gemini";
import type { createOpenaiChatCompletions } from "@tanstack/ai-openai";
import type { AiProvider, KeyedAiProvider } from "../types";
import { claudeCodeText } from "./claudeCodeAdapter";

export type BackendConfig =
  | { provider: "claude_code"; model: string }
  | { provider: "ollama"; serverUrl: string; model: string }
  | { provider: KeyedAiProvider; apiKey: string; model: string };

/** A TanStack AI text adapter plus the provider-native bits `chat()` needs. */
export interface TextBackend {
  provider: AiProvider;
  adapter: AnyTextAdapter;
  /** `modelOptions` that cap the reply at `maxTokens`, in the provider's own key. */
  outputLimit: (maxTokens: number) => Record<string, unknown> | undefined;
  /** The connection test also needs a non-empty reply (the CLI can exit 0 with nothing). */
  testNeedsText?: boolean;
}

const GITHUB_MODELS_URL = "https://models.github.ai/inference";

const maxTokens = (n: number) => ({ max_tokens: n });
const noLimit = () => undefined;

/*
 * Model ids come from settings at runtime, so they are typed as the adapter's
 * model union only to satisfy the factory signatures; ids outside the
 * adapters' catalogs still go out as given.
 */
type AnthropicModel = Parameters<typeof createAnthropicChat>[0];
type GeminiModel = Parameters<typeof createGeminiChat>[0];
type OpenAIModel = Parameters<typeof createOpenaiChatCompletions>[0];

/**
 * Builds the TanStack AI adapter for a provider. Provider packages load on
 * first use, so the default Claude Code path ships no HTTP SDKs. The hosted
 * APIs are called from the webview with the browser fetch, as before (their
 * CORS allows it). A local Ollama / LM Studio server goes through the Tauri
 * HTTP plugin.
 */
export async function createTextBackend(config: BackendConfig): Promise<TextBackend> {
  switch (config.provider) {
    case "claude_code":
      return {
        provider: "claude_code",
        adapter: claudeCodeText(config.model),
        // The CLI picks its own output limit.
        outputLimit: noLimit,
        testNeedsText: true,
      };
    case "claude": {
      const { createAnthropicChat } = await import("@tanstack/ai-anthropic");
      return {
        provider: "claude",
        adapter: createAnthropicChat(config.model as AnthropicModel, config.apiKey, {
          dangerouslyAllowBrowser: true,
        }),
        outputLimit: maxTokens,
      };
    }
    case "openai": {
      const { createOpenaiChatCompletions } = await import("@tanstack/ai-openai");
      return {
        provider: "openai",
        adapter: createOpenaiChatCompletions(config.model as OpenAIModel, config.apiKey, {
          dangerouslyAllowBrowser: true,
        }),
        outputLimit: maxTokens,
      };
    }
    case "gemini": {
      const { createGeminiChat } = await import("@tanstack/ai-gemini");
      return {
        provider: "gemini",
        adapter: createGeminiChat(config.model as GeminiModel, config.apiKey),
        // Velo never capped Gemini: 2.5 models spend output tokens on thinking.
        outputLimit: noLimit,
      };
    }
    case "copilot": {
      const { openaiCompatibleText } = await import("@tanstack/ai-openai/compatible");
      return {
        provider: "copilot",
        adapter: openaiCompatibleText(config.model, {
          name: "github-models",
          baseURL: GITHUB_MODELS_URL,
          apiKey: config.apiKey,
          defaultHeaders: { "X-GitHub-Api-Version": "2022-11-28" },
          dangerouslyAllowBrowser: true,
        }),
        outputLimit: maxTokens,
      };
    }
    case "ollama": {
      const [{ openaiCompatibleText }, { fetch: tauriFetch }] = await Promise.all([
        import("@tanstack/ai-openai/compatible"),
        import("@tauri-apps/plugin-http"),
      ]);
      return {
        provider: "ollama",
        adapter: openaiCompatibleText(config.model, {
          name: "ollama",
          baseURL: `${config.serverUrl.replace(/\/+$/, "")}/v1`,
          apiKey: "ollama",
          dangerouslyAllowBrowser: true,
          fetch: tauriFetch,
        }),
        outputLimit: maxTokens,
      };
    }
  }
}
