export type AiProvider = "claude" | "openai" | "gemini" | "ollama" | "copilot" | "claude_code";

/** Providers that authenticate with an API key and a fixed model list. */
export type KeyedAiProvider = Exclude<AiProvider, "ollama" | "claude_code">;

export const CLAUDE_CODE_MODELS: ModelOption[] = [
  { id: "haiku", label: "Haiku (fastest)" },
  { id: "sonnet", label: "Sonnet" },
  { id: "opus", label: "Opus" },
];

export interface AiCompletionRequest {
  systemPrompt: string;
  userContent: string;
  maxTokens?: number;
}

export interface AiProviderClient {
  complete(req: AiCompletionRequest): Promise<string>;
  testConnection(): Promise<boolean>;
}

export const DEFAULT_MODELS: Record<AiProvider, string> = {
  claude: "claude-haiku-5-5",
  openai: "gpt-4o-mini",
  gemini: "gemini-2.5-flash",
  ollama: "llama3.2",
  copilot: "openai/gpt-4o-mini",
  claude_code: "haiku",
};

export interface ModelOption {
  id: string;
  label: string;
}

export const PROVIDER_MODELS: Record<KeyedAiProvider, ModelOption[]> = {
  claude: [
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
    { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
    { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
  ],
  openai: [
    { id: "gpt-4o-mini", label: "GPT-4o Mini" },
    { id: "gpt-4o", label: "GPT-4o" },
    { id: "gpt-4.1-nano", label: "GPT-4.1 Nano" },
    { id: "gpt-4.1-mini", label: "GPT-4.1 Mini" },
    { id: "gpt-4.1", label: "GPT-4.1" },
  ],
  gemini: [
    { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
    { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
  ],
  copilot: [
    { id: "openai/gpt-4o-mini", label: "GPT-4o Mini (Low)" },
    { id: "openai/gpt-4.1-nano", label: "GPT-4.1 Nano (Low)" },
    { id: "openai/gpt-4.1-mini", label: "GPT-4.1 Mini (High)" },
    { id: "openai/gpt-4o", label: "GPT-4o (High)" },
    { id: "openai/gpt-4.1", label: "GPT-4.1 (High)" },
  ],
};

export const MODEL_SETTINGS: Record<KeyedAiProvider, string> = {
  claude: "claude_model",
  openai: "openai_model",
  gemini: "gemini_model",
  copilot: "copilot_model",
};

/**
 * The stored model for a keyed provider, mapped onto the current list. Older
 * builds saved dated Claude ids and Gemini preview ids that the APIs no longer
 * serve, so a stale id moves to the current model of the same family.
 */
export function resolveModel(provider: KeyedAiProvider, stored: string | null | undefined): string {
  if (!stored) return DEFAULT_MODELS[provider];
  const options = PROVIDER_MODELS[provider];
  if (options.some((m) => m.id === stored)) return stored;
  if (provider === "claude" || provider === "gemini") {
    const family = ["haiku", "sonnet", "opus", "fable", "flash", "pro"].find((f) => stored.includes(f));
    const match = family && options.find((m) => m.id.includes(family));
    return match ? match.id : DEFAULT_MODELS[provider];
  }
  return stored;
}
