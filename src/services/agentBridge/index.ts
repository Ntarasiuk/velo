import { invoke } from "@tauri-apps/api/core";
import { runAs } from "@/services/signals";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { TOOLS } from "./tools";

interface AgentCommand {
  id: number;
  tool: string | null;
  args: Record<string, unknown>;
}

export async function runAgentCommand(tool: string | null, args: Record<string, unknown>): Promise<unknown> {
  if (tool === "list_tools") {
    return { result: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) };
  }
  const found = TOOLS.find((t) => t.name === tool);
  if (!found) return { error: `Unknown tool: ${tool}` };
  try {
    // run_triage can take minutes and marks its own actions; wrapping it would count the user's
    // actions in that time as the agent's.
    if (found.name === "run_triage") return { result: await found.run(args ?? {}) };
    return { result: await runAs("agent", () => found.run(args ?? {})) };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Answer commands from the local agent endpoint (see src-tauri/src/agent_bridge.rs).
 * Only the main window listens, so a command runs once.
 */
export async function startAgentBridge(): Promise<UnlistenFn> {
  // One listener per window, ever. Dev re-runs startup (StrictMode, hot reload),
  // and a second listener would run every command twice.
  const slot = window as unknown as { __veloAgentBridge?: Promise<UnlistenFn> };
  const previous = slot.__veloAgentBridge;
  const next = (async () => {
    if (previous) (await previous.catch(() => null))?.();
    return listen<AgentCommand>("agent-command", async (event) => {
      const { id, tool, args } = event.payload;
      const result = await runAgentCommand(tool, args);
      await invoke("agent_bridge_respond", { id, result });
    });
  })();
  slot.__veloAgentBridge = next;
  return next;
}
