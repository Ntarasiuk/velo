import { runAgentCommand } from "./index";

const select = vi.fn();
vi.mock("../db/connection", () => ({ getDb: async () => ({ select, execute: vi.fn() }) }));

describe("agent bridge", () => {
  beforeEach(() => select.mockReset());

  it("describes its tools with a schema each", async () => {
    const { result } = (await runAgentCommand("list_tools", {})) as { result: { name: string; inputSchema: { type: string } }[] };
    expect(result.map((t) => t.name)).toEqual(expect.arrayContaining(["create_mail_rule", "create_smart_folder", "set_view", "act_on_threads"]));
    expect(result.every((t) => t.inputSchema.type === "object")).toBe(true);
  });

  it("reports an unknown tool and a missing argument as errors", async () => {
    expect(await runAgentCommand("nope", {})).toEqual({ error: "Unknown tool: nope" });
    expect(await runAgentCommand("list_labels", {})).toEqual({ error: "Missing required argument: accountId" });
  });

  it("runs a read-only query", async () => {
    select.mockResolvedValue([{ n: 3 }]);
    expect(await runAgentCommand("query_db", { sql: "SELECT COUNT(*) AS n FROM threads;" })).toEqual({ result: [{ n: 3 }] });
    expect(select.mock.calls[0]![0]).toContain("LIMIT 1000");
  });

  it.each([
    "DELETE FROM threads",
    "SELECT 1; DROP TABLE threads",
    "SELECT access_token FROM accounts",
    "SELECT * FROM threads WHERE id IN (SELECT value FROM settings)",
  ])("refuses %s", async (sql) => {
    const out = (await runAgentCommand("query_db", { sql })) as { error?: string };
    expect(out.error).toBeTruthy();
    expect(select).not.toHaveBeenCalled();
  });

  it("refuses an empty or oversized thread batch", async () => {
    const base = { accountId: "a", action: "archive" };
    expect(await runAgentCommand("act_on_threads", { ...base, threadIds: [] })).toEqual({ error: "threadIds is empty" });
    const many = Array.from({ length: 501 }, (_, i) => `t${i}`);
    expect(await runAgentCommand("act_on_threads", { ...base, threadIds: many })).toEqual({ error: "At most 500 threads per call" });
  });
});
