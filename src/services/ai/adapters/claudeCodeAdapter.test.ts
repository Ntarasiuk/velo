import { describe, it, expect, beforeEach, vi } from "vitest";
import { chat } from "@tanstack/ai";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn() }));

import { invoke } from "@tauri-apps/api/core";
import { claudeCodeText, ClaudeCodeTextAdapter } from "./claudeCodeAdapter";
import { createTextBackend } from "./index";
import { createChatClient } from "../chatClient";
import { toAiError } from "../errors";
import type { AiProviderClient } from "../types";

const mockInvoke = vi.mocked(invoke);

/** The client the provider manager builds for `claude_code`. */
function claudeCodeClient(model = "haiku"): AiProviderClient {
  const client = createTextBackend({ provider: "claude_code", model }).then(createChatClient);
  return {
    complete: async (req) => (await client).complete(req),
    testConnection: async () => (await client).testConnection(),
  };
}

describe("claude_code adapter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("is a TanStack AI text adapter for the CLI model", () => {
    const adapter = claudeCodeText("sonnet");
    expect(adapter).toBeInstanceOf(ClaudeCodeTextAdapter);
    expect(adapter.kind).toBe("text");
    expect(adapter.name).toBe("claude-code");
    expect(adapter.model).toBe("sonnet");
  });

  describe("complete", () => {
    it("invokes claude_cli_complete with exactly the system prompt, user content and model", async () => {
      mockInvoke.mockResolvedValue("A short summary.");

      const result = await claudeCodeClient("haiku").complete({
        systemPrompt: "Summarize this.",
        userContent: "<email_content>Hello</email_content>",
      });

      expect(result).toBe("A short summary.");
      expect(mockInvoke).toHaveBeenCalledTimes(1);
      expect(mockInvoke).toHaveBeenCalledWith("claude_cli_complete", {
        systemPrompt: "Summarize this.",
        userContent: "<email_content>Hello</email_content>",
        model: "haiku",
      });
    });

    it("passes the configured model alias through", async () => {
      mockInvoke.mockResolvedValue("ok");
      await claudeCodeClient("opus").complete({ systemPrompt: "s", userContent: "u" });
      expect(mockInvoke).toHaveBeenCalledWith("claude_cli_complete", expect.objectContaining({ model: "opus" }));
    });

    it("ignores maxTokens: the CLI has no such flag", async () => {
      mockInvoke.mockResolvedValue("ok");
      await claudeCodeClient().complete({ systemPrompt: "s", userContent: "u", maxTokens: 50 });
      expect(Object.keys(mockInvoke.mock.calls[0]![1] as object).sort()).toEqual(["model", "systemPrompt", "userContent"]);
    });

    it("returns the CLI output unchanged, JSON included", async () => {
      const raw = '["Sounds good.", "Thanks, will do!", "Got it."]';
      mockInvoke.mockResolvedValue(raw);
      expect(await claudeCodeClient().complete({ systemPrompt: "s", userContent: "u" })).toBe(raw);
    });

    it("returns an empty string when the CLI prints nothing", async () => {
      mockInvoke.mockResolvedValue("");
      expect(await claudeCodeClient().complete({ systemPrompt: "s", userContent: "u" })).toBe("");
    });

    it("rejects with the CLI's error text, which maps to a NETWORK_ERROR AiError", async () => {
      // Tauri rejects with the Rust command's Err(String), not an Error.
      mockInvoke.mockRejectedValue("Claude Code CLI error: Invalid model");

      const err = await claudeCodeClient()
        .complete({ systemPrompt: "s", userContent: "u" })
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toBe("Claude Code CLI error: Invalid model");
      const aiErr = toAiError(err);
      expect(aiErr.code).toBe("NETWORK_ERROR");
      expect(aiErr.message).toBe("Claude Code CLI error: Invalid model");
    });

    it("maps a CLI rate-limit message to RATE_LIMITED", async () => {
      mockInvoke.mockRejectedValue("Claude Code CLI error: rate limit reached");
      const err = await claudeCodeClient()
        .complete({ systemPrompt: "s", userContent: "u" })
        .catch((e: unknown) => e);
      expect(toAiError(err).code).toBe("RATE_LIMITED");
    });
  });

  describe("testConnection", () => {
    it("sends the ping prompt and succeeds on a non-empty reply", async () => {
      mockInvoke.mockResolvedValue("ok");
      expect(await claudeCodeClient("sonnet").testConnection()).toBe(true);
      expect(mockInvoke).toHaveBeenCalledWith("claude_cli_complete", {
        systemPrompt: "Reply with the single word: ok",
        userContent: "ping",
        model: "sonnet",
      });
    });

    it("fails on an empty reply", async () => {
      mockInvoke.mockResolvedValue("");
      expect(await claudeCodeClient().testConnection()).toBe(false);
    });

    it("fails when the CLI cannot be launched", async () => {
      mockInvoke.mockRejectedValue("Failed to launch Claude Code CLI: No such file or directory");
      expect(await claudeCodeClient().testConnection()).toBe(false);
    });
  });

  describe("through chat()", () => {
    it("streams the reply as one text delta between RUN_STARTED and RUN_FINISHED", async () => {
      const run = vi.fn().mockResolvedValue("Hello there");
      const types: string[] = [];
      let text = "";
      for await (const chunk of chat({
        adapter: claudeCodeText("haiku", run),
        systemPrompts: ["Be brief."],
        messages: [{ role: "user", content: "Hi" }],
        threadId: "t-1",
        debug: false,
      })) {
        types.push(chunk.type);
        if (chunk.type === "TEXT_MESSAGE_CONTENT") text += chunk.delta;
      }
      expect(text).toBe("Hello there");
      expect(types[0]).toBe("RUN_STARTED");
      expect(types.at(-1)).toBe("RUN_FINISHED");
      expect(types.filter((t) => t === "TEXT_MESSAGE_CONTENT")).toHaveLength(1);
    });

    it("joins several system prompts and flattens a multi-turn history", async () => {
      const run = vi.fn().mockResolvedValue("answer");
      await chat({
        adapter: claudeCodeText("haiku", run),
        systemPrompts: ["One.", "Two."],
        messages: [
          { role: "user", content: "Q1" },
          { role: "assistant", content: "A1" },
          { role: "user", content: "Q2" },
        ],
        threadId: "t-2",
        stream: false,
        debug: false,
      });
      expect(run).toHaveBeenCalledWith({
        systemPrompt: "One.\n\nTwo.",
        userContent: "User: Q1\n\nAssistant: A1\n\nUser: Q2",
        model: "haiku",
      });
    });

    it("supports structured output by asking for JSON and parsing it (code fence tolerated)", async () => {
      const run = vi.fn().mockResolvedValue('```json\n{"title":"Pay invoice","priority":"high"}\n```');
      const schema = {
        type: "object",
        properties: { title: { type: "string" }, priority: { type: "string" } },
        required: ["title", "priority"],
      } as const;

      const result = await chat({
        adapter: claudeCodeText("haiku", run),
        systemPrompts: ["Extract a task."],
        messages: [{ role: "user", content: "Please pay the invoice today." }],
        threadId: "t-3",
        outputSchema: schema,
        debug: false,
      });

      expect(result).toEqual({ title: "Pay invoice", priority: "high" });
      // No tools: one CLI call, straight to structured output.
      expect(run).toHaveBeenCalledTimes(1);
      const args = run.mock.calls[0]![0] as { systemPrompt: string };
      expect(args.systemPrompt).toContain("Extract a task.");
      expect(args.systemPrompt).toContain("JSON Schema");
      expect(args.systemPrompt).toContain('"priority"');
    });

    it("rejects structured output when the reply is not JSON", async () => {
      const run = vi.fn().mockResolvedValue("Sorry, I can't.");
      await expect(
        chat({
          adapter: claudeCodeText("haiku", run),
          messages: [{ role: "user", content: "x" }],
          threadId: "t-4",
          outputSchema: { type: "object", properties: {} },
          debug: false,
        }),
      ).rejects.toThrow();
    });
  });
});
