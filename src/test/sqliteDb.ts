import { DatabaseSync } from "node:sqlite";

/**
 * An in-memory SQLite database behind the same select/execute interface as
 * @tauri-apps/plugin-sql, for tests that need real SQL. Tauri's `$1` style
 * placeholders become SQLite's numbered `?1`.
 */
export interface TestDb {
  select<T>(sql: string, params?: unknown[]): Promise<T>;
  execute(sql: string, params?: unknown[]): Promise<{ rowsAffected: number }>;
  raw: DatabaseSync;
}

const toSqlite = (sql: string) => sql.replace(/\$(\d+)/g, "?$1");

function bind(params: unknown[] = []): (string | number | null | bigint)[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === "boolean") return p ? 1 : 0;
    return p as string | number | bigint;
  });
}

export function createTestDb(): TestDb {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys = ON");
  return {
    raw,
    async select<T>(sql: string, params?: unknown[]): Promise<T> {
      return raw.prepare(toSqlite(sql)).all(...bind(params)) as T;
    },
    async execute(sql: string, params?: unknown[]) {
      if (!params?.length) {
        // Schema scripts, comment-only statements and BEGIN/COMMIT.
        try {
          raw.exec(sql);
        } catch (err) {
          throw new Error(`${(err as Error).message} in: ${sql.slice(0, 300)}`);
        }
        const row = raw.prepare("SELECT changes() AS n").get() as { n: number };
        return { rowsAffected: Number(row.n) };
      }
      const result = raw.prepare(toSqlite(sql)).run(...bind(params));
      return { rowsAffected: Number(result.changes) };
    },
  };
}
