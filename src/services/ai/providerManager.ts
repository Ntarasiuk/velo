import { getSetting, getSecureSetting } from "@/services/db/settings";
import { AiError } from "./errors";
import type { AiProvider, AiProviderClient, KeyedAiProvider } from "./types";
import { DEFAULT_MODELS, MODEL_SETTINGS, resolveModel } from "./types";
import { createTextBackend, type BackendConfig } from "./adapters";
import { createChatClient } from "./chatClient";

const API_KEY_SETTINGS: Record<KeyedAiProvider, string> = {
  claude: "claude_api_key",
  openai: "openai_api_key",
  gemini: "gemini_api_key",
  copilot: "copilot_api_key",
};

/** The client for the current settings; rebuilt when the provider, key, URL or model changes. */
let cachedProvider: { key: string; client: AiProviderClient } | null = null;

export async function getActiveProviderName(): Promise<AiProvider> {
  const setting = await getSetting("ai_provider");
  if (setting === "openai" || setting === "gemini" || setting === "ollama" || setting === "copilot" || setting === "claude") return setting;
  // Personal fork: default to the Claude subscription via the Claude Code CLI.
  return "claude_code";
}

async function getBackendConfig(): Promise<BackendConfig> {
  const provider = await getActiveProviderName();
  if (provider === "ollama") {
    const serverUrl = (await getSetting("ollama_server_url")) ?? "http://localhost:11434";
    const model = (await getSetting("ollama_model")) ?? DEFAULT_MODELS.ollama;
    return { provider, serverUrl, model };
  }
  if (provider === "claude_code") {
    const model = (await getSetting("claude_code_model")) ?? DEFAULT_MODELS.claude_code;
    return { provider, model };
  }
  const apiKey = await getSecureSetting(API_KEY_SETTINGS[provider]);
  if (!apiKey) {
    throw new AiError("NOT_CONFIGURED", `${provider} API key not configured`);
  }
  const model = resolveModel(provider, await getSetting(MODEL_SETTINGS[provider]));
  return { provider, apiKey, model };
}

export async function getActiveProvider(): Promise<AiProviderClient> {
  const config = await getBackendConfig();
  // In memory only; never logged.
  const key = JSON.stringify(config);
  if (cachedProvider && cachedProvider.key === key) return cachedProvider.client;
  const client = createChatClient(await createTextBackend(config));
  cachedProvider = { key, client };
  return client;
}

export async function isAiAvailable(): Promise<boolean> {
  try {
    const enabled = await getSetting("ai_enabled");
    if (enabled === "false") return false;
    const providerName = await getActiveProviderName();
    if (providerName === "ollama") {
      const serverUrl = await getSetting("ollama_server_url");
      return !!serverUrl;
    }
    if (providerName === "claude_code") return true;
    const keySetting = API_KEY_SETTINGS[providerName];
    const key = await getSecureSetting(keySetting);
    return !!key;
  } catch {
    return false;
  }
}

export function clearProviderClients(): void {
  cachedProvider = null;
}
