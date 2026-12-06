/**
 * HTTP request counts for the three big Gmail workloads, measured end to end
 * through the real GmailClient against a stubbed fetch (no network).
 *
 * "Before" numbers come from the code these replaced, which made exactly one
 * request per thread: threads.modify per thread for bulk actions, threads.get
 * (full) per affected thread in delta sync, and threads.list pages of 100 +
 * threads.get per thread in initial sync.
 */
import { createTestDb, type TestDb } from "@/test/sqliteDb";
import { gmailMessage, gmailThread } from "@/test/gmailFixtures";

let db: TestDb;
vi.mock("@/services/db/connection", async (orig) => ({ ...(await orig<object>()), getDb: async () => db }));
vi.mock("../gmailPacing", () => ({ acquireCallSlots: async () => {} }));
vi.mock("@/services/categorization/ruleEngine", () => ({ categorizeByRules: () => "Primary" }));
vi.mock("@/services/db/bundleRules", () => ({ getBundleRule: async () => null, holdThread: vi.fn(), getNextDeliveryTime: vi.fn() }));
vi.mock("../filters/filterEngine", () => ({ applyFiltersToMessages: vi.fn() }));
vi.mock("@/services/ai/categorizationManager", () => ({ categorizeNewThreads: vi.fn() }));
vi.mock("@/services/smartLabels/smartLabelManager", () => ({ applySmartLabelsToMessages: vi.fn() }));
vi.mock("../notifications/notificationManager", () => ({ queueNewEmailNotification: vi.fn(), shouldNotifyForMessage: () => false }));
vi.mock("../screener/screener", () => ({ senderMayNotify: async () => false }));
vi.mock("../db/threadExtras", async (orig) => ({ ...(await orig<object>()), shouldNotifyThread: async () => false }));
vi.mock("@/stores/uiStore", () => ({ useUIStore: { getState: () => ({ isOnline: true }) } }));
vi.mock("@/router/navigate", () => ({ navigateToThread: vi.fn(), getSelectedThreadId: () => null }));

let client: GmailClient;
vi.mock("./tokenManager", () => ({ getGmailClient: async () => client }));

import { GmailClient } from "./client";
import { runMigrations } from "../db/migrations";
import { deltaSync, initialSync } from "./sync";
import { executeBulkGmailAction } from "../emailActions";
import { storeParsedMessage } from "./history";
import { parseGmailMessage } from "./messageParser";

/** Documented quota units (developers.google.com/workspace/gmail/api/reference/quota). */
function unitsOf(method: string, path: string): number {
  if (path.startsWith("/messages/batchModify")) return 50;
  if (/^\/threads\/[^/?]+\/modify/.test(path)) return 10;
  if (/^\/threads\/[^/?]+\?format=full/.test(path)) return 120;
  if (/^\/threads\/[^/?]+\?format=minimal/.test(path)) return 40;
  if (/^\/messages\/[^/?]+\?format=full/.test(path)) return 60;
  if (path.startsWith("/history")) return 2;
  if (path.startsWith("/threads")) return 10;
  if (path.startsWith("/labels")) return 1;
  return method === "GET" ? 5 : 10;
}

interface Meter {
  http: number;
  calls: number;
  units: number;
}

/** A fake Gmail: `answer` gets each REST call or inner batch call and returns [status, body]. */
function fakeGmail(answer: (method: string, path: string) => [number, unknown?]): Meter {
  const meter: Meter = { http: 0, calls: 0, units: 0 };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    meter.http++;
    if (url === "https://gmail.googleapis.com/batch/gmail/v1") {
      const inner = [...String(init.body).matchAll(/^(GET|POST|PUT|PATCH|DELETE) \/gmail\/v1\/users\/me(\S+)/gm)];
      let text = "";
      inner.forEach((m, i) => {
        meter.calls++;
        meter.units += unitsOf(m[1]!, m[2]!);
        const [status, body] = answer(m[1]!, m[2]!);
        text += `--r\r\nContent-Type: application/http\r\nContent-ID: <response-item-${i}>\r\n\r\nHTTP/1.1 ${status} X\r\n\r\n${body === undefined ? "" : JSON.stringify(body)}\r\n`;
      });
      return new Response(`${text}--r--\r\n`, { status: 200, headers: { "Content-Type": "multipart/mixed; boundary=r" } });
    }
    const path = url.replace("https://www.googleapis.com/gmail/v1/users/me", "");
    const method = init.method ?? "GET";
    meter.calls++;
    meter.units += unitsOf(method, path);
    const [status, body] = answer(method, path);
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  });
  return meter;
}

const results: string[] = [];
const report = (name: string, before: { http: number; units: number }, after: Meter) => {
  results.push(
    `${name.padEnd(44)} before ${String(before.http).padStart(6)} req / ${String(before.units).padStart(9)} units` +
      `   after ${String(after.http).padStart(4)} req (${after.calls} calls) / ${String(after.units).padStart(9)} units`,
  );
};

beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  db = createTestDb();
  await runMigrations();
  await db.execute("INSERT INTO accounts (id, email) VALUES ('acc', 'me@example.com')");
  client = new GmailClient("acc", "cid", { accessToken: "t", refreshToken: "r", expiresAt: 9_999_999_999 });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(console.log).mockRestore();
});
afterAll(() => {
  console.log(`\nGmail request counts\n${results.join("\n")}\n`);
});

/** Store threads as a previous sync of this code would have, up to history id 100. */
async function seed(threads: { id: string; messages: number; labels: string[] }[]) {
  await db.execute("UPDATE accounts SET history_id = '100', labels_history_id = '100'");
  for (const t of threads) {
    await db.execute("INSERT INTO threads (id, account_id) VALUES ($1, 'acc')", [t.id]);
    for (let i = 0; i < t.messages; i++) {
      await storeParsedMessage("acc", parseGmailMessage(gmailMessage(`${t.id}-m${i}`, t.id, t.labels, { date: 1_000 + i })));
    }
  }
}

describe("Gmail request counts", () => {
  it("mark all read: 4,300 conversations", async () => {
    // One message in most conversations, three in every tenth: 5,160 messages.
    const threads = Array.from({ length: 4300 }, (_, i) => ({ id: `t${i}`, messages: i % 10 === 0 ? 3 : 1, labels: ["INBOX", "UNREAD"] }));
    await seed(threads);
    const meter = fakeGmail(() => [204]);
    const progress = vi.fn();
    const failed = await executeBulkGmailAction("acc", threads.map((t) => t.id), { type: "markRead", read: true }, progress);
    expect(failed).toEqual([]);
    expect(meter.http).toBe(6);
    expect(progress).toHaveBeenCalledTimes(6);
    report("Mark all read, 4,300 conversations", { http: 4300, units: 4300 * 10 }, meter);
  });

  it("delta: 20 label changes + 3 new messages in stored threads", async () => {
    await seed(Array.from({ length: 23 }, (_, i) => ({ id: `t${i}`, messages: 2, labels: ["INBOX", "UNREAD"] })));
    const history = [
      ...Array.from({ length: 20 }, (_, i) => ({ id: "1", labelsRemoved: [{ message: { id: `t${i}-m0`, threadId: `t${i}` }, labelIds: ["UNREAD"] }] })),
      ...[20, 21, 22].map((i) => ({ id: "2", messagesAdded: [{ message: { id: `t${i}-new`, threadId: `t${i}`, labelIds: ["INBOX", "UNREAD"] } }] })),
    ];
    const meter = fakeGmail((_m, path) => {
      if (path.startsWith("/history")) return [200, { history, historyId: "500" }];
      const id = /^\/messages\/([^?]+)/.exec(path)?.[1];
      if (id) return [200, gmailMessage(id, id.replace("-new", ""), ["INBOX", "UNREAD"], { date: 9_000 })];
      return [500];
    });
    await deltaSync(client, "acc", "100");
    expect(meter.http).toBe(2);
    expect(meter.calls).toBe(4);
    const [{ n }] = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM messages");
    expect(n).toBe(49);
    report("Delta, 20 label changes + 3 new messages", { http: 1 + 23, units: 2 + 23 * 120 }, meter);
  });

  it("delta: 20 label changes + 3 new messages that start new threads", async () => {
    await seed(Array.from({ length: 20 }, (_, i) => ({ id: `t${i}`, messages: 2, labels: ["INBOX", "UNREAD"] })));
    const history = [
      ...Array.from({ length: 20 }, (_, i) => ({ id: "1", labelsRemoved: [{ message: { id: `t${i}-m0`, threadId: `t${i}` }, labelIds: ["UNREAD"] }] })),
      ...[1, 2, 3].map((i) => ({ id: "2", messagesAdded: [{ message: { id: `n${i}`, threadId: `n${i}`, labelIds: ["INBOX", "UNREAD"] } }] })),
    ];
    const meter = fakeGmail((_m, path) => {
      if (path.startsWith("/history")) return [200, { history, historyId: "500" }];
      const id = /^\/threads\/([^?]+)/.exec(path)?.[1];
      if (id) return [200, gmailThread(id, [gmailMessage(id, id, ["INBOX", "UNREAD"])])];
      return [500];
    });
    await deltaSync(client, "acc", "100");
    expect(meter.http).toBe(2);
    report("Delta, 20 label changes + 3 new threads", { http: 1 + 23, units: 2 + 23 * 120 }, meter);
  });

  it("initial sync: 16,000 threads", { timeout: 120_000 }, async () => {
    const TOTAL = 16_000;
    const meter = fakeGmail((_m, path) => {
      if (path.startsWith("/labels")) return [200, { labels: [] }];
      if (path.startsWith("/profile")) return [200, { emailAddress: "me@example.com", messagesTotal: 0, threadsTotal: 0, historyId: "70" }];
      if (path.startsWith("/threads?")) {
        const params = new URLSearchParams(path.split("?")[1]);
        const start = Number(params.get("pageToken") ?? 0);
        const size = Number(params.get("maxResults"));
        const end = Math.min(start + size, TOTAL);
        const threads = Array.from({ length: end - start }, (_, i) => ({ id: `t${start + i}` }));
        return [200, end < TOTAL ? { threads, nextPageToken: String(end) } : { threads }];
      }
      const id = /^\/threads\/([^?]+)/.exec(path)![1]!;
      return [200, gmailThread(id, [gmailMessage(`${id}-m`, id, ["INBOX"])], "77")];
    });
    await initialSync(client, "acc", 365);
    const [{ n }] = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM threads");
    expect(n).toBe(TOTAL);
    expect(meter.http).toBe(1 + 1 + 32 + 320);
    report("Initial sync, 16,000 threads", { http: 1 + 160 + TOTAL, units: 1 + 160 * 10 + TOTAL * 120 }, meter);
  });
});
