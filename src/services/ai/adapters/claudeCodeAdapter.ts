import { invoke } from "@tauri-apps/api/core";
import { BaseTextAdapter } from "@tanstack/ai/adapters";
import { toRunErrorPayload } from "@tanstack/ai/adapter-internals";
import type { StructuredOutputOptions, StructuredOutputResult } from "@tanstack/ai/adapters";
import {
  EventType,
  type AdapterYieldChunk,
  type DefaultMessageMetadataByModality,
  type ModelMessage,
  type SystemPrompt,
  type TextOptions,
} from "@tanstack/ai";

/** The Tauri command that runs one completion through the Claude Code CLI. */
export const CLAUDE_CLI_COMMAND = "claude_cli_complete";

/** Arguments of the `claude_cli_complete` Tauri command. */
export interface ClaudeCliArgs {
  systemPrompt: string;
  userContent: string;
  model: string;
}

/** Runs the CLI once and resolves to its stdout. Injectable for tests. */
export type ClaudeCliRunner = (args: ClaudeCliArgs) => Promise<string>;

const runClaudeCli: ClaudeCliRunner = (args) =>
  invoke<string>(CLAUDE_CLI_COMMAND, { ...args });

function systemText(prompts: ReadonlyArray<SystemPrompt> | undefined): string {
  return (prompts ?? [])
    .map((p) => (typeof p === "string" ? p : p.content))
    .filter((p) => p.length > 0)
    .join("\n\n");
}

function messageText(message: ModelMessage): string {
  const { content } = message;
  if (typeof content === "string") return content;
  if (!content) return "";
  return content
    .map((part) => (part.type === "text" ? part.content : ""))
    .join("");
}

/**
 * The CLI takes one prompt on stdin. A single user message goes through as
 * is, so a one-shot completion sends exactly what it did before TanStack AI.
 * A longer history is flattened into a labelled transcript.
 */
function userText(messages: ReadonlyArray<ModelMessage>): string {
  if (messages.length === 1 && messages[0]!.role === "user") {
    return messageText(messages[0]!);
  }
  return messages
    .map((m) => `${m.role === "assistant" ? "Assistant" : "User"}: ${messageText(m)}`)
    .join("\n\n");
}

function stripCodeFence(text: string): string {
  const fenced = text.trim().match(/^```[a-z]*\s*\n?([\s\S]*?)\n?```$/i);
  return (fenced ? fenced[1]! : text).trim();
}

/**
 * TanStack AI text adapter for the user's Claude subscription. Each model
 * call runs the locally installed Claude Code CLI through the
 * `claude_cli_complete` Tauri command (tools, MCP, settings and sessions all
 * off on the Rust side). No API key involved.
 *
 * The CLI answers in one piece, so the stream is one text delta.
 */
export class ClaudeCodeTextAdapter<TModel extends string = string> extends BaseTextAdapter<
  TModel,
  Record<string, never>,
  readonly ["text"],
  DefaultMessageMetadataByModality
> {
  readonly name = "claude-code";
  override readonly provider = "claude-code";
  override readonly inputModalities = ["text"] as const;
  private readonly run: ClaudeCliRunner;

  constructor(model: TModel, run: ClaudeCliRunner = runClaudeCli) {
    super({}, model);
    this.run = run;
  }

  async *chatStream(options: TextOptions<Record<string, never>>): AsyncIterable<AdapterYieldChunk> {
    const model = this.model;
    const runId = options.runId ?? this.generateId();
    const threadId = options.threadId;
    yield {
      type: EventType.RUN_STARTED,
      runId,
      threadId,
      model,
      timestamp: Date.now(),
      ...(options.parentRunId ? { parentRunId: options.parentRunId } : {}),
    };

    let text: string;
    try {
      text = await this.run({
        systemPrompt: systemText(options.systemPrompts),
        userContent: userText(options.messages),
        model,
      });
    } catch (err) {
      const payload = toRunErrorPayload(err, "Claude Code CLI failed");
      yield {
        type: EventType.RUN_ERROR,
        model,
        timestamp: Date.now(),
        message: payload.message,
        ...(payload.code !== undefined ? { code: payload.code } : {}),
        error: payload.code !== undefined ? { message: payload.message, code: payload.code } : { message: payload.message },
      };
      return;
    }

    if (options.abortController?.signal.aborted) return;

    if (text) {
      const messageId = `${runId}-text`;
      yield { type: EventType.TEXT_MESSAGE_START, messageId, role: "assistant", model, timestamp: Date.now() };
      yield { type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta: text, model, timestamp: Date.now() };
      yield { type: EventType.TEXT_MESSAGE_END, messageId, model, timestamp: Date.now() };
    }

    yield {
      type: EventType.RUN_FINISHED,
      runId,
      threadId,
      model,
      timestamp: Date.now(),
      finishReason: "stop",
    };
  }

  /**
   * The CLI has no native JSON mode: ask for JSON matching the schema in the
   * system prompt, then parse the reply (a code fence is tolerated).
   */
  async structuredOutput(
    options: StructuredOutputOptions<Record<string, never>>,
  ): Promise<StructuredOutputResult<unknown>> {
    const { chatOptions, outputSchema } = options;
    const instruction =
      "Reply with only a JSON value that matches this JSON Schema. No prose, no code fence.\n" +
      JSON.stringify(outputSchema);
    const base = systemText(chatOptions.systemPrompts);
    const rawText = await this.run({
      systemPrompt: base ? `${base}\n\n${instruction}` : instruction,
      userContent: userText(chatOptions.messages),
      model: this.model,
    });
    let data: unknown;
    try {
      data = JSON.parse(stripCodeFence(rawText));
    } catch {
      throw Object.assign(new Error("claude-code.structuredOutput: the reply is not valid JSON"), { rawText });
    }
    return { data, rawText, model: this.model };
  }
}

/** A Claude Code CLI adapter for a CLI model alias (`haiku`, `sonnet`, `opus`). */
export function claudeCodeText<TModel extends string>(
  model: TModel,
  run?: ClaudeCliRunner,
): ClaudeCodeTextAdapter<TModel> {
  return new ClaudeCodeTextAdapter(model, run);
}
