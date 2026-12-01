import { invoke } from "@tauri-apps/api/core";
import type { AiProviderClient, AiCompletionRequest } from "../types";

/**
 * Routes completions through the locally installed Claude Code CLI, which is
 * signed in with the user's Claude subscription. No API key involved.
 */
export function createClaudeCodeProvider(model: string): AiProviderClient {
  return {
    complete(req: AiCompletionRequest): Promise<string> {
      return invoke<string>("claude_cli_complete", {
        systemPrompt: req.systemPrompt,
        userContent: req.userContent,
        model,
      });
    },

    async testConnection(): Promise<boolean> {
      try {
        const out = await invoke<string>("claude_cli_complete", {
          systemPrompt: "Reply with the single word: ok",
          userContent: "ping",
          model,
        });
        return out.length > 0;
      } catch {
        return false;
      }
    },
  };
}
