import { createTestDb } from "@/test/sqliteDb";

const db = createTestDb();
vi.mock("@/services/db/connection", async (orig) => ({ ...(await orig<object>()), getDb: async () => db }));

import { runMigrations } from "./migrations";

describe("migrations on a real SQLite database", () => {
  it("apply in full and keep per-message Gmail labels", async () => {
    await runMigrations();
    const cols = await db.select<{ name: string }[]>("PRAGMA table_info(messages)");
    expect(cols.map((c) => c.name)).toContain("label_ids");
    // Running again is a no-op.
    await runMigrations();
  });
});
