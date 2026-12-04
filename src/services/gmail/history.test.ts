import { createTestDb, type TestDb } from "@/test/sqliteDb";
import { fakeBatch, gmailMessage, gmailThread, ok, status } from "@/test/gmailFixtures";
import type { BatchCall, BatchPart } from "./batch";
import type { GmailClient, GmailHistoryItem, GmailThread } from "./client";

let db: TestDb;
vi.mock("@/services/db/connection", async (orig) => ({ ...(await orig<object>()), getDb: async () => db }));

import { runMigrations } from "../db/migrations";
import { parseGmailMessage, type ParsedMessage } from "./messageParser";
import {
  applyHistoryDelta,
  applyLabelOps,
  collectHistory,
  foldHistory,
  planThread,
  resetHistoryFieldsFallback,
  storeParsedMessage,
  type AppliedThread,
  type ApplyHistoryDeps,
} from "./history";
import { recomputeThreadFromMessages } from "../db/threads";

const A = "acc";

/** Store a thread the way a full sync does: messages with labels, then the thread row. */
async function seedThread(threadId: string, messages: ReturnType<typeof gmailMessage>[], opts: { legacy?: boolean } = {}) {
  await db.execute("INSERT INTO threads (id, account_id) VALUES ($1, $2)", [threadId, A]);
  for (const m of messages) {
    const parsed = parseGmailMessage(m);
    await storeParsedMessage(A, opts.legacy ? { ...parsed, labelIds: undefined as unknown as string[] } : parsed);
  }
  await recomputeThreadFromMessages(A, threadId);
}

async function thread(threadId: string) {
  const rows = await db.select<{ is_read: number; is_starred: number; message_count: number; snippet: string; last_message_at: number; has_attachments: number; subject: string }[]>(
    "SELECT * FROM threads WHERE account_id = $1 AND id = $2",
    [A, threadId],
  );
  const labels = await db.select<{ label_id: string }[]>(
    "SELECT label_id FROM thread_labels WHERE account_id = $1 AND thread_id = $2 ORDER BY label_id",
    [A, threadId],
  );
  return rows[0] ? { ...rows[0], labels: labels.map((l) => l.label_id) } : undefined;
}

async function messageLabels(id: string): Promise<string[] | null> {
  const rows = await db.select<{ label_ids: string | null }[]>("SELECT label_ids FROM messages WHERE id = $1", [id]);
  return rows[0]?.label_ids ? (JSON.parse(rows[0].label_ids) as string[]).sort() : null;
}

function deps(overrides: Partial<ApplyHistoryDeps> = {}) {
  const applied: AppliedThread[] = [];
  const full: string[] = [];
  const d: ApplyHistoryDeps = {
    hasPendingLocalChanges: async () => false,
    storeFullThread: async (t: GmailThread, parsed: ParsedMessage[]) => {
      full.push(t.id);
      await db.execute("INSERT OR IGNORE INTO threads (id, account_id) VALUES ($1, $2)", [t.id, A]);
      for (const p of parsed) await storeParsedMessage(A, p);
      return (await recomputeThreadFromMessages(A, t.id))!.labelIds;
    },
    afterThread: async (r) => {
      applied.push(r);
    },
    ...overrides,
  };
  return { d, applied, full };
}

const added = (id: string, threadId: string, labelIds: string[]): GmailHistoryItem => ({
  id: "1",
  messagesAdded: [{ message: { id, threadId, labelIds } as never }],
});
const labelsAdded = (id: string, threadId: string, labelIds: string[]): GmailHistoryItem => ({
  id: "1",
  labelsAdded: [{ message: { id, threadId } as never, labelIds }],
});
const labelsRemoved = (id: string, threadId: string, labelIds: string[]): GmailHistoryItem => ({
  id: "1",
  labelsRemoved: [{ message: { id, threadId } as never, labelIds }],
});
const deleted = (id: string, threadId: string): GmailHistoryItem => ({
  id: "1",
  messagesDeleted: [{ message: { id, threadId } as never }],
});

const clientWith = (answer: (call: BatchCall) => BatchPart) => {
  const fake = fakeBatch(answer);
  return { client: { batch: fake.batch } as unknown as GmailClient, calls: fake.calls, batch: fake.batch };
};
const noFetch = () => clientWith(() => {
  throw new Error("should not fetch");
});

beforeEach(async () => {
  db = createTestDb();
  await runMigrations();
  await db.execute("INSERT INTO accounts (id, email) VALUES ($1, $2)", [A, "me@example.com"]);
});

describe("foldHistory / applyLabelOps / planThread", () => {
  it("groups records per thread in order and spots new unread inbox mail", () => {
    const delta = foldHistory([
      added("m3", "t1", ["INBOX", "UNREAD"]),
      labelsRemoved("m1", "t1", ["UNREAD"]),
      labelsAdded("m1", "t1", ["STARRED"]),
      deleted("m9", "t2"),
      added("m4", "t2", ["SENT"]),
    ]);
    expect([...delta.threads.keys()]).toEqual(["t1", "t2"]);
    expect(delta.threads.get("t1")!.labelOps).toEqual([
      { messageId: "m1", add: [], remove: ["UNREAD"] },
      { messageId: "m1", add: ["STARRED"], remove: [] },
    ]);
    expect([...delta.newInboxMessageIds]).toEqual(["m3"]);
    expect(applyLabelOps(["INBOX", "UNREAD"], delta.threads.get("t1")!.labelOps).sort()).toEqual(["INBOX", "STARRED"]);
  });

  it("fetches whole threads it has never stored and re-reads threads it cannot apply changes to", () => {
    const d = { added: [], deleted: new Set<string>(), labelOps: [{ messageId: "mX", add: ["A"], remove: [] }] };
    expect(planThread(d, false, new Map())).toBe("full");
    expect(planThread(d, true, new Map([["m1", ["INBOX"]]]))).toBe("reconcile"); // unknown message
    expect(planThread({ ...d, labelOps: [] }, true, new Map([["m1", null]]))).toBe("reconcile"); // labels unknown
    expect(planThread({ ...d, labelOps: [] }, true, new Map([["m1", ["INBOX"]]]))).toBe("incremental");
  });
});

describe("applyHistoryDelta", () => {
  it("applies label changes without any fetch and recomputes read, starred and labels", async () => {
    await seedThread("t1", [
      gmailMessage("m1", "t1", ["INBOX", "UNREAD"], { date: 1000 }),
      gmailMessage("m2", "t1", ["INBOX", "UNREAD"], { date: 2000 }),
    ]);
    expect((await thread("t1"))!.is_read).toBe(0);

    const { client, batch } = noFetch();
    const { d, applied } = deps();
    await applyHistoryDelta(client, A, foldHistory([
      labelsRemoved("m1", "t1", ["UNREAD"]),
      labelsRemoved("m2", "t1", ["UNREAD", "INBOX"]),
      labelsRemoved("m1", "t1", ["INBOX"]),
      labelsAdded("m2", "t1", ["STARRED", "Label_7"]),
    ]), d);

    expect(batch).not.toHaveBeenCalled();
    const t = (await thread("t1"))!;
    expect(t.is_read).toBe(1);
    expect(t.is_starred).toBe(1);
    expect(t.labels).toEqual(["Label_7", "STARRED"]);
    expect(await messageLabels("m2")).toEqual(["Label_7", "STARRED"]);
    expect(applied.map((a) => [a.threadId, a.plan, a.fetched.length])).toEqual([["t1", "incremental", 0]]);
  });

  it("deletes messages locally and drops a thread with none left", async () => {
    await seedThread("t1", [
      gmailMessage("m1", "t1", ["INBOX"], { date: 1000, snippet: "first" }),
      gmailMessage("m2", "t1", ["INBOX", "UNREAD"], { date: 2000, snippet: "second", attachment: true }),
    ]);
    await seedThread("t2", [gmailMessage("m3", "t2", ["INBOX"])]);
    expect((await thread("t1"))!.has_attachments).toBe(1);

    const { client, batch } = noFetch();
    await applyHistoryDelta(client, A, foldHistory([deleted("m2", "t1"), deleted("m3", "t2")]), deps().d);

    expect(batch).not.toHaveBeenCalled();
    const t1 = (await thread("t1"))!;
    expect(t1).toMatchObject({ message_count: 1, snippet: "first", last_message_at: 1000, is_read: 1, has_attachments: 0 });
    expect(await thread("t2")).toBeUndefined();
    expect(await db.select("SELECT * FROM attachments WHERE message_id = 'm2'")).toEqual([]);
  });

  it("fetches only the new message of a stored thread and recomputes its aggregates", async () => {
    await seedThread("t1", [gmailMessage("m1", "t1", ["INBOX"], { date: 1000, subject: "Hello" })]);
    const reply = gmailMessage("m2", "t1", ["INBOX", "UNREAD"], { date: 5000, snippet: "a reply", attachment: true, subject: "Re: Hello" });
    const { client, calls } = clientWith((c) => (c.path.startsWith("/messages/m2") ? ok(reply) : status(500)));
    const { d, applied } = deps();

    const delta = foldHistory([added("m2", "t1", ["INBOX", "UNREAD"])]);
    await applyHistoryDelta(client, A, delta, d);

    expect(calls.map((c) => c.path)).toEqual(["/messages/m2?format=full"]);
    const t = (await thread("t1"))!;
    expect(t).toMatchObject({ message_count: 2, snippet: "a reply", last_message_at: 5000, is_read: 0, has_attachments: 1, subject: "Hello" });
    expect(t.labels).toEqual(["INBOX", "UNREAD"]);
    expect(applied[0]!.fetched.map((m) => m.id)).toEqual(["m2"]);
    expect(delta.newInboxMessageIds.has("m2")).toBe(true);
  });

  it("skips a new message that was deleted again before it could be fetched", async () => {
    await seedThread("t1", [gmailMessage("m1", "t1", ["INBOX"])]);
    const { client, calls } = clientWith(() => status(404, "Not Found"));
    await applyHistoryDelta(client, A, foldHistory([added("m2", "t1", ["INBOX"]), added("m3", "t1", ["INBOX"]), deleted("m3", "t1")]), deps().d);
    // m3 was added and deleted inside the window: never fetched. m2 404s: ignored.
    expect(calls.map((c) => c.path)).toEqual(["/messages/m2?format=full"]);
    expect((await thread("t1"))!.message_count).toBe(1);
  });

  it("fetches a whole thread it has never stored", async () => {
    const t = gmailThread("t9", [gmailMessage("m9", "t9", ["INBOX", "UNREAD"])]);
    const { client, calls } = clientWith(() => ok(t));
    const { d, full, applied } = deps();
    await applyHistoryDelta(client, A, foldHistory([added("m9", "t9", ["INBOX", "UNREAD"])]), d);
    expect(calls.map((c) => c.path)).toEqual(["/threads/t9?format=full"]);
    expect(full).toEqual(["t9"]);
    expect(applied[0]).toMatchObject({ threadId: "t9", plan: "full" });
    expect((await thread("t9"))!.labels).toEqual(["INBOX", "UNREAD"]);
  });

  it("re-reads labels (format=minimal) for threads stored before labels were kept, then fetches what is missing", async () => {
    await seedThread("t1", [gmailMessage("m1", "t1", ["INBOX", "UNREAD"]), gmailMessage("m2", "t1", ["INBOX"], { date: 1_800_000_000_000 })], { legacy: true });
    expect(await messageLabels("m1")).toBeNull();

    const m3 = gmailMessage("m3", "t1", ["INBOX"], { date: 1_900_000_000_000, snippet: "newest" });
    const { client, calls } = clientWith((c) => {
      if (c.path.startsWith("/threads/t1?format=minimal")) {
        // m2 is gone, m1 is read now, m3 is new.
        return ok({ id: "t1", historyId: "9", messages: [{ id: "m1", labelIds: ["INBOX"] }, { id: "m3", labelIds: ["INBOX"] }] });
      }
      if (c.path.startsWith("/messages/m3")) return ok(m3);
      return status(500);
    });
    const { d, applied } = deps();
    await applyHistoryDelta(client, A, foldHistory([labelsRemoved("m1", "t1", ["UNREAD"])]), d);

    expect(calls.map((c) => c.path.split("&")[0])).toEqual(["/threads/t1?format=minimal", "/messages/m3?format=full"]);
    expect(calls[0]!.path).toContain("fields=");
    const t = (await thread("t1"))!;
    expect(t).toMatchObject({ message_count: 2, is_read: 1, snippet: "newest" });
    expect(await messageLabels("m1")).toEqual(["INBOX"]);
    expect(applied[0]!.plan).toBe("reconcile");
  });

  it("re-reads a stored thread when a change names a message it does not have", async () => {
    await seedThread("t1", [gmailMessage("m1", "t1", ["INBOX"])]);
    const { client, calls } = clientWith((c) =>
      c.path.startsWith("/threads/") ? ok({ id: "t1", messages: [{ id: "m1", labelIds: ["INBOX", "STARRED"] }] }) : status(500),
    );
    await applyHistoryDelta(client, A, foldHistory([labelsAdded("mUnknown", "t1", ["STARRED"])]), deps().d);
    expect(calls).toHaveLength(1);
    expect((await thread("t1"))!.is_starred).toBe(1);
  });

  it("deletes a stored thread that is gone from the server", async () => {
    await seedThread("t1", [gmailMessage("m1", "t1", ["INBOX"])], { legacy: true });
    const { client } = clientWith(() => status(404));
    await applyHistoryDelta(client, A, foldHistory([labelsAdded("m1", "t1", ["STARRED"])]), deps().d);
    expect(await thread("t1")).toBeUndefined();
  });

  it("leaves threads with pending local changes alone and forgets their labels", async () => {
    await seedThread("t1", [gmailMessage("m1", "t1", ["INBOX", "UNREAD"])]);
    const { client, batch } = noFetch();
    const { d, applied } = deps({ hasPendingLocalChanges: async (id) => id === "t1" });
    await applyHistoryDelta(client, A, foldHistory([labelsRemoved("m1", "t1", ["UNREAD"])]), d);
    expect(batch).not.toHaveBeenCalled();
    expect(applied).toEqual([]);
    expect((await thread("t1"))!.is_read).toBe(0);
    // Next change to it re-reads the thread instead of applying onto stale labels.
    expect(await messageLabels("m1")).toBeNull();
  });

  it("keeps going when one thread fails and marks it for a re-read", async () => {
    await seedThread("t1", [gmailMessage("m1", "t1", ["INBOX"])]);
    await seedThread("t2", [gmailMessage("m2", "t2", ["INBOX", "UNREAD"])]);
    const { client } = clientWith(() => status(500, "backend error"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await applyHistoryDelta(client, A, foldHistory([added("mNew", "t1", ["INBOX"]), labelsRemoved("m2", "t2", ["UNREAD"])]), deps().d);
    expect((await thread("t2"))!.is_read).toBe(1);
    expect(await messageLabels("m1")).toBeNull();
    errors.mockRestore();
  });
});

describe("collectHistory", () => {
  beforeEach(() => resetHistoryFieldsFallback());

  it("asks for trimmed records, follows pages, and keeps the last history id", async () => {
    const getHistory = vi.fn()
      .mockResolvedValueOnce({ history: [labelsAdded("m1", "t1", ["STARRED"])], historyId: "5", nextPageToken: "p2" })
      .mockResolvedValueOnce({ history: [deleted("m2", "t2")], historyId: "6" });
    const delta = await collectHistory({ getHistory } as unknown as GmailClient, "1");
    expect(delta.historyId).toBe("6");
    expect([...delta.threads.keys()]).toEqual(["t1", "t2"]);
    expect(getHistory.mock.calls[0]![3]).toMatchObject({ maxResults: 500, fields: expect.stringContaining("labelsAdded") });
    expect(getHistory.mock.calls[1]![2]).toBe("p2");
  });

  it("drops the field list when Gmail refuses it", async () => {
    const getHistory = vi.fn()
      .mockRejectedValueOnce(new Error("Gmail API error: 400 Invalid field selection"))
      .mockResolvedValue({ history: [], historyId: "7" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await collectHistory({ getHistory } as unknown as GmailClient, "1");
    await collectHistory({ getHistory } as unknown as GmailClient, "1");
    expect(getHistory.mock.calls.map((c) => (c[3] as { fields?: string }).fields)).toEqual([expect.any(String), undefined, undefined]);
    warn.mockRestore();
  });

  it("passes a 404 (history too old) through", async () => {
    const getHistory = vi.fn().mockRejectedValue(new Error("Gmail API error: 404 Not Found"));
    await expect(collectHistory({ getHistory } as unknown as GmailClient, "1")).rejects.toThrow("404");
  });
});
