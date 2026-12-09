import { createTestDb, type TestDb } from "@/test/sqliteDb";
import { fakeBatch, gmailMessage, gmailThread, ok, status } from "@/test/gmailFixtures";
import type { BatchCall, BatchPart } from "./batch";
import type { GmailClient, GmailHistoryItem } from "./client";

let db: TestDb;
vi.mock("@/services/db/connection", async (orig) => ({ ...(await orig<object>()), getDb: async () => db }));

const mockCategory = vi.fn().mockReturnValue("Primary");
vi.mock("@/services/categorization/ruleEngine", () => ({
  categorizeByRules: (...a: unknown[]) => mockCategory(...a),
}));
vi.mock("@/services/db/bundleRules", () => ({
  getBundleRule: vi.fn().mockResolvedValue(null),
  holdThread: vi.fn(),
  getNextDeliveryTime: vi.fn(),
}));
const mockFilters = vi.fn();
vi.mock("../filters/filterEngine", () => ({ applyFiltersToMessages: (...a: unknown[]) => mockFilters(...a) }));
vi.mock("@/services/ai/categorizationManager", () => ({ categorizeNewThreads: vi.fn() }));
vi.mock("@/services/smartLabels/smartLabelManager", () => ({ applySmartLabelsToMessages: vi.fn() }));

const mockNotify = vi.fn();
const mockShouldNotify = vi.fn().mockReturnValue(true);
const mockThreadWantsNotify = vi.fn().mockResolvedValue(false);
const mockSenderMayNotify = vi.fn().mockResolvedValue(true);
vi.mock("../db/threadExtras", () => ({
  shouldNotifyThread: (...args: unknown[]) => mockThreadWantsNotify(...args),
}));
vi.mock("../screener/screener", () => ({
  senderMayNotify: (...args: unknown[]) => mockSenderMayNotify(...args),
}));
vi.mock("../notifications/notificationManager", () => ({
  queueNewEmailNotification: (...args: unknown[]) => mockNotify(...args),
  shouldNotifyForMessage: (...args: unknown[]) => mockShouldNotify(...args),
}));

import { runMigrations } from "../db/migrations";
import { deltaSync, initialSync, setInitialSyncRetryWaitMs } from "./sync";

setInitialSyncRetryWaitMs(0);

const A = "account-1";

interface FakeClientOptions {
  history?: GmailHistoryItem[];
  historyError?: Error;
  answer?: (call: BatchCall) => BatchPart;
  pages?: { threads: { id: string }[]; nextPageToken?: string }[];
}

function fakeClient(opts: FakeClientOptions = {}) {
  const fake = fakeBatch(opts.answer ?? (() => status(500)));
  const pages = [...(opts.pages ?? [])];
  const client = {
    getHistory: opts.historyError
      ? vi.fn().mockRejectedValue(opts.historyError)
      : vi.fn().mockResolvedValue({ history: opts.history ?? [], historyId: "200" }),
    batch: fake.batch,
    modifyThread: vi.fn().mockResolvedValue({}),
    listLabels: vi.fn().mockResolvedValue({ labels: [{ id: "INBOX", name: "INBOX", type: "system" }] }),
    listThreads: vi.fn(async () => pages.shift() ?? { threads: [] }),
    getProfile: vi.fn(async () => ({ emailAddress: "me@example.com", messagesTotal: 0, threadsTotal: 0, historyId: "100" })),
  };
  return { client: client as unknown as GmailClient & typeof client, calls: fake.calls };
}

const newMail = (id: string, threadId: string, labelIds = ["INBOX", "UNREAD"]): GmailHistoryItem => ({
  id: "100",
  messagesAdded: [{ message: { id, threadId, labelIds } as never }],
});

/** Answers threads.get for unknown threads with a one-message thread. */
const wholeThread = (labelIds = ["INBOX", "UNREAD"]) => (call: BatchCall) => {
  const m = /^\/threads\/([^?]+)\?format=full/.exec(call.path);
  if (!m) return status(500);
  const id = decodeURIComponent(m[1]!);
  return ok(gmailThread(id, [gmailMessage(`msg-${id}`, id, labelIds, { from: "Sender <sender@example.com>", subject: `Subject for msg-${id}` })], "150"));
};

async function labelsOf(threadId: string) {
  const rows = await db.select<{ label_id: string }[]>(
    "SELECT label_id FROM thread_labels WHERE thread_id = $1 ORDER BY label_id",
    [threadId],
  );
  return rows.map((r) => r.label_id);
}

async function seedThread(threadId: string, messageLabels: string[], extra = "") {
  const { client } = fakeClient({
    history: [newMail(`msg-${threadId}`, threadId, messageLabels)],
    answer: wholeThread(messageLabels),
  });
  await deltaSync(client, A, "1");
  if (extra) await db.execute(extra, [threadId]);
  mockNotify.mockClear();
}

beforeEach(async () => {
  db = createTestDb();
  await runMigrations();
  await db.execute("INSERT INTO accounts (id, email) VALUES ($1, $2)", [A, "me@example.com"]);
  mockNotify.mockClear();
  mockFilters.mockClear();
  mockShouldNotify.mockReturnValue(true);
  mockSenderMayNotify.mockReset().mockResolvedValue(true);
  mockThreadWantsNotify.mockReset().mockResolvedValue(false);
  mockCategory.mockReturnValue("Primary");
});

describe("deltaSync notifications", () => {
  it("sends notification for new unread inbox message", async () => {
    const { client } = fakeClient({ history: [newMail("msg-thread-1", "thread-1")], answer: wholeThread() });
    await deltaSync(client, A, "99");
    expect(mockNotify).toHaveBeenCalledWith("Sender", "Subject for msg-thread-1", "thread-1", A, "sender@example.com");
    expect(mockFilters).toHaveBeenCalledWith(A, [expect.objectContaining({ id: "msg-thread-1" })]);
  });

  it("stays silent for a sender the Screener has not let in", async () => {
    mockSenderMayNotify.mockResolvedValueOnce(false);
    const { client } = fakeClient({ history: [newMail("msg-thread-9", "thread-9")], answer: wholeThread() });
    await deltaSync(client, A, "99");
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("notifies for a thread the user asked to hear about, whatever the filters say", async () => {
    mockThreadWantsNotify.mockResolvedValueOnce(true);
    mockSenderMayNotify.mockResolvedValueOnce(false);
    mockShouldNotify.mockReturnValue(false);
    const { client } = fakeClient({ history: [newMail("msg-thread-9", "thread-9")], answer: wholeThread() });
    await deltaSync(client, A, "99");
    expect(mockNotify).toHaveBeenCalledWith("Sender", "Subject for msg-thread-9", "thread-9", A, "sender@example.com");
  });

  it("does not send notification for read messages", async () => {
    const { client } = fakeClient({ history: [newMail("msg-thread-2", "thread-2", ["INBOX"])], answer: wholeThread(["INBOX"]) });
    await deltaSync(client, A, "99");
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("does not send notification for sent messages", async () => {
    const { client } = fakeClient({ history: [newMail("msg-thread-3", "thread-3", ["SENT"])], answer: wholeThread(["SENT"]) });
    await deltaSync(client, A, "99");
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("notifies for a reply in a stored thread, fetching only that message", async () => {
    await seedThread("t1", ["INBOX"]);
    const reply = gmailMessage("r1", "t1", ["INBOX", "UNREAD"], { from: "Bob <bob@example.com>", subject: "Re: hi", date: 1_800_000_000_000 });
    const { client, calls } = fakeClient({
      history: [newMail("r1", "t1")],
      answer: (c) => (c.path.startsWith("/messages/r1") ? ok(reply) : status(500)),
    });
    await deltaSync(client, A, "200");
    expect(calls.map((c) => c.path)).toEqual(["/messages/r1?format=full"]);
    expect(mockNotify).toHaveBeenCalledWith("Bob", "Re: hi", "t1", A, "bob@example.com");
  });
});

describe("deltaSync", () => {
  it("applies label-only changes with one history call and no fetches", async () => {
    await seedThread("t1", ["INBOX", "UNREAD"]);
    const { client, calls } = fakeClient({
      history: [{ id: "101", labelsRemoved: [{ message: { id: "msg-t1", threadId: "t1" } as never, labelIds: ["UNREAD", "INBOX"] }] }],
    });
    await deltaSync(client, A, "200");
    expect(client.getHistory).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([]);
    expect(await labelsOf("t1")).toEqual([]);
    const [t] = await db.select<{ is_read: number }[]>("SELECT is_read FROM threads WHERE id = 't1'");
    expect(t!.is_read).toBe(1);
    const [acct] = await db.select<{ history_id: string }[]>("SELECT history_id FROM accounts");
    expect(acct!.history_id).toBe("200");
  });

  it("archives a muted thread that comes back to the inbox", async () => {
    await seedThread("t1", ["Label_1"], "UPDATE threads SET is_muted = 1 WHERE id = $1");
    const reply = gmailMessage("r1", "t1", ["INBOX", "UNREAD"], { date: 1_800_000_000_000 });
    const { client } = fakeClient({ history: [newMail("r1", "t1")], answer: () => ok(reply) });
    await deltaSync(client, A, "200");
    expect(client.modifyThread).toHaveBeenCalledWith("t1", undefined, ["INBOX"]);
    expect(await labelsOf("t1")).toEqual(["Label_1", "UNREAD"]);
    const [m] = await db.select<{ label_ids: string }[]>("SELECT label_ids FROM messages WHERE id = 'r1'");
    expect(JSON.parse(m!.label_ids)).not.toContain("INBOX");
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("auto-archives by category for threads updated in place", async () => {
    await seedThread("t1", ["Label_1"]);
    await db.execute("INSERT INTO settings (key, value) VALUES ('auto_archive_categories', 'Promotions')");
    mockCategory.mockReturnValue("Promotions");
    const { client, calls } = fakeClient({
      history: [{ id: "101", labelsAdded: [{ message: { id: "msg-t1", threadId: "t1" } as never, labelIds: ["INBOX"] }] }],
    });
    await deltaSync(client, A, "200");
    expect(calls).toEqual([]);
    expect(client.modifyThread).toHaveBeenCalledWith("t1", undefined, ["INBOX"]);
    expect(await labelsOf("t1")).toEqual(["Label_1"]);
    const [cat] = await db.select<{ category: string }[]>("SELECT category FROM thread_categories WHERE thread_id = 't1'");
    expect(cat!.category).toBe("Promotions");
  });

  it("leaves threads with pending local operations alone", async () => {
    await seedThread("t1", ["INBOX", "UNREAD"]);
    await db.execute(
      "INSERT INTO pending_operations (id, account_id, operation_type, resource_id, params) VALUES ('op', $1, 'markRead', 't1', '{}')",
      [A],
    );
    const { client } = fakeClient({
      history: [{ id: "101", labelsRemoved: [{ message: { id: "msg-t1", threadId: "t1" } as never, labelIds: ["INBOX"] }] }],
    });
    await deltaSync(client, A, "200");
    expect(await labelsOf("t1")).toEqual(["INBOX", "UNREAD"]);
  });

  it("re-reads labels instead of applying changes when another build synced last", async () => {
    await seedThread("t1", ["INBOX", "UNREAD"]);
    // The stored labels are current up to 200, but the account resumes from 300.
    const { client, calls } = fakeClient({
      history: [{ id: "301", labelsRemoved: [{ message: { id: "msg-t1", threadId: "t1" } as never, labelIds: ["UNREAD"] }] }],
      answer: () => ok({ id: "t1", messages: [{ id: "msg-t1", labelIds: [] }] }),
    });
    await deltaSync(client, A, "300");
    expect(calls.map((c) => c.path.split("?")[0])).toEqual(["/threads/t1"]);
    expect(calls[0]!.path).toContain("format=minimal");
    expect(await labelsOf("t1")).toEqual([]);
  });

  it("asks for a full re-sync when the history id is too old", async () => {
    const { client } = fakeClient({ historyError: new Error("Gmail API error: 404 Not Found") });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(deltaSync(client, A, "1")).rejects.toThrow("HISTORY_EXPIRED");
    warn.mockRestore();
  });
});

describe("initialSync", () => {
  it("lists 500 ids a page, fetches threads 20 per batch and stores the history id from before listing", async () => {
    const ids = Array.from({ length: 120 }, (_, i) => ({ id: `t${i}` }));
    const { client, calls } = fakeClient({
      pages: [{ threads: ids.slice(0, 100), nextPageToken: "p2" }, { threads: ids.slice(100) }],
      answer: (call) => {
        if (call.path.startsWith("/threads/t7?")) return status(404, "gone");
        const id = /^\/threads\/([^?]+)/.exec(call.path)![1]!;
        return ok(gmailThread(id, [gmailMessage(`m-${id}`, id, ["INBOX"])], id === "t3" ? "999" : "150"));
      },
    });
    const progress = vi.fn();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await initialSync(client, A, 30, progress);
    errors.mockRestore();

    expect(client.listThreads).toHaveBeenCalledWith(expect.objectContaining({ maxResults: 500, fields: "threads/id,nextPageToken" }));
    // 100 + 20 ids → batches of 20 (pages are not merged).
    expect(client.batch.mock.calls.map((c) => (c[0] as unknown[]).length)).toEqual([20, 20, 20, 20, 20, 20]);
    expect(calls).toHaveLength(120);
    const [{ n }] = await db.select<{ n: number }[]>("SELECT COUNT(*) AS n FROM threads");
    expect(n).toBe(119);
    const [acct] = await db.select<{ history_id: string }[]>("SELECT history_id FROM accounts");
    // From getProfile before listing, so changes during the sync are replayed by the next delta.
    expect(acct!.history_id).toBe("100");
    expect(progress).toHaveBeenLastCalledWith({ phase: "done", current: 120, total: 120 });
    const [m] = await db.select<{ label_ids: string }[]>("SELECT label_ids FROM messages WHERE id = 'm-t0'");
    expect(JSON.parse(m!.label_ids)).toEqual(["INBOX"]);
  });

  it("on a re-sync, removes threads in the window that Gmail no longer lists", async () => {
    const recent = `UPDATE threads SET last_message_at = ${Date.now()} WHERE id = $1`;
    await seedThread("kept", ["INBOX"], recent);
    await seedThread("gone", ["INBOX"], recent);
    await seedThread("trashed", ["TRASH"], recent);
    await seedThread("old", ["INBOX"]);
    const { client } = fakeClient({ pages: [{ threads: [{ id: "kept" }] }], answer: wholeThread(["INBOX"]) });
    await initialSync(client, A, 30, undefined, true);
    const rows = await db.select<{ id: string }[]>("SELECT id FROM threads ORDER BY id");
    expect(rows.map((r) => r.id)).toEqual(["kept", "old", "trashed"]);
  });

  it("removes nothing and is not marked synced when a thread keeps failing", async () => {
    await seedThread("gone", ["INBOX"], `UPDATE threads SET last_message_at = ${Date.now()} WHERE id = $1`);
    await db.execute("UPDATE accounts SET history_id = NULL");
    const { client } = fakeClient({ pages: [{ threads: [{ id: "t1" }] }], answer: () => status(500) });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(initialSync(client, A, 30, undefined, true)).rejects.toThrow(/incomplete/);
    errors.mockRestore();
    const rows = await db.select<{ id: string }[]>("SELECT id FROM threads");
    expect(rows.map((r) => r.id)).toEqual(["gone"]);
    const [acct] = await db.select<{ history_id: string | null }[]>("SELECT history_id FROM accounts");
    expect(acct!.history_id).toBeNull();
  });

  it("retries threads that failed, then marks the account synced", async () => {
    const tries = new Map<string, number>();
    const whole = wholeThread(["INBOX"]);
    const { client } = fakeClient({
      pages: [{ threads: [{ id: "t1" }, { id: "t2" }] }],
      answer: (call) => {
        const id = /^\/threads\/([^?]+)/.exec(call.path)![1]!;
        tries.set(id, (tries.get(id) ?? 0) + 1);
        return id === "t2" && tries.get(id) === 1 ? status(429, "rate limited") : whole(call);
      },
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await initialSync(client, A, 30);
    errors.mockRestore();
    const rows = await db.select<{ id: string }[]>("SELECT id FROM threads ORDER BY id");
    expect(rows.map((r) => r.id)).toEqual(["t1", "t2"]);
    const [acct] = await db.select<{ history_id: string }[]>("SELECT history_id FROM accounts");
    expect(acct!.history_id).toBe("100");
  });

  it("resumes a stopped full sync without fetching threads it already stored", async () => {
    await seedThread("t1", ["INBOX"]);
    await db.execute("UPDATE accounts SET history_id = NULL");
    const { client, calls } = fakeClient({ pages: [{ threads: [{ id: "t1" }, { id: "t2" }] }], answer: wholeThread(["INBOX"]) });
    await initialSync(client, A, 30);
    expect(calls.map((c) => c.path)).toEqual(["/threads/t2?format=full"]);
    const rows = await db.select<{ id: string }[]>("SELECT id FROM threads ORDER BY id");
    expect(rows.map((r) => r.id)).toEqual(["t1", "t2"]);
  });
});
