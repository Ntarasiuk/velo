import type { GmailClient } from "./client";
import { BATCH_MODIFY_MAX_IDS } from "./client";
import { isRetryableStatus } from "./batch";
import { classifyError } from "@/utils/networkErrors";

/**
 * Label changes on many Gmail threads at once.
 *
 * Threads whose messages are stored locally change with messages.batchModify
 * (up to 1000 message ids per call, 50 quota units). Threads with no stored
 * messages change with threads.modify sent through the HTTP batch endpoint
 * (10 units each, 50 per request), which is also the fallback when Gmail
 * refuses a batchModify call. Looking up their message ids first
 * (threads.get, 40 units even as format=minimal) would cost more than
 * threads.modify itself.
 */

export interface LabelChange {
  add: string[];
  remove: string[];
}

/** One parent thread and the threads merged into it, which follow it. */
export interface BulkUnit {
  threadId: string;
  members: string[];
}

export interface BulkGroup {
  units: BulkUnit[];
  /** Stored message ids of every member, for batchModify. */
  messageIds: string[];
  /** Members with no stored messages: changed with threads.modify. */
  unknownThreads: string[];
}

/**
 * Pack units into groups whose message ids fit one batchModify call. A unit
 * with more than 1000 messages gets a group of its own (sent in several calls).
 */
export function groupForBatchModify(
  units: BulkUnit[],
  messageIdsByThread: Map<string, string[]>,
  maxIds = BATCH_MODIFY_MAX_IDS,
): BulkGroup[] {
  const groups: BulkGroup[] = [];
  let current: BulkGroup | null = null;
  for (const unit of units) {
    const ids: string[] = [];
    const unknown: string[] = [];
    for (const member of unit.members) {
      const stored = messageIdsByThread.get(member);
      if (stored && stored.length > 0) ids.push(...stored);
      else unknown.push(member);
    }
    if (!current || (current.messageIds.length > 0 && current.messageIds.length + ids.length > maxIds)) {
      current = { units: [], messageIds: [], unknownThreads: [] };
      groups.push(current);
    }
    current.units.push(unit);
    current.messageIds.push(...ids);
    current.unknownThreads.push(...unknown);
  }
  return groups;
}

/** Per thread: done, worth queueing for a later retry, or failed for good. */
export type ThreadOutcome = "ok" | "retry" | "failed";

async function modifyEachThread(
  client: GmailClient,
  threadIds: string[],
  change: LabelChange,
  out: Map<string, ThreadOutcome>,
): Promise<void> {
  if (threadIds.length === 0) return;
  const body: Record<string, string[]> = {};
  if (change.add.length > 0) body.addLabelIds = change.add;
  if (change.remove.length > 0) body.removeLabelIds = change.remove;
  const parts = await client.batch(
    threadIds.map((id) => ({ method: "POST" as const, path: `/threads/${encodeURIComponent(id)}/modify`, body })),
  );
  parts.forEach((part, i) => {
    const id = threadIds[i]!;
    if (part.status >= 200 && part.status < 300) out.set(id, "ok");
    else {
      console.error(`Failed to modify thread ${id}: ${part.status} ${part.text}`);
      out.set(id, isRetryableStatus(part.status, part.text) ? "retry" : "failed");
    }
  });
}

/**
 * Apply `change` to every thread of a group on the server. Never throws;
 * resolves with an outcome per member thread.
 */
export async function modifyGroupOnServer(
  client: GmailClient,
  group: BulkGroup,
  change: LabelChange,
): Promise<Map<string, ThreadOutcome>> {
  const out = new Map<string, ThreadOutcome>();
  const unknown = new Set(group.unknownThreads);
  const known = group.units.flatMap((u) => u.members).filter((m) => !unknown.has(m));

  if (group.messageIds.length > 0) {
    try {
      await client.batchModifyMessages(group.messageIds, change.add, change.remove);
      for (const id of known) out.set(id, "ok");
    } catch (err) {
      const classified = classifyError(err);
      if (classified.isRetryable || /ratelimitexceeded|resource_exhausted/i.test(classified.message)) {
        for (const id of known) out.set(id, "retry");
      } else {
        // Refused (e.g. an id that no longer exists): change each thread on its own.
        console.warn("[bulkModify] batchModify refused, falling back to threads.modify:", classified.message);
        await modifyEachThread(client, known, change, out);
      }
    }
  }
  await modifyEachThread(client, group.unknownThreads, change, out);
  return out;
}

/**
 * Permanently delete threads (threads.delete), 50 per HTTP batch request.
 * A thread that is already gone (404) counts as deleted. Never throws.
 */
export async function deleteThreadsOnServer(
  client: GmailClient,
  threadIds: string[],
): Promise<Map<string, ThreadOutcome>> {
  const out = new Map<string, ThreadOutcome>();
  if (threadIds.length === 0) return out;
  const parts = await client.batch(
    threadIds.map((id) => ({ method: "DELETE" as const, path: `/threads/${encodeURIComponent(id)}` })),
  );
  parts.forEach((part, i) => {
    const id = threadIds[i]!;
    if ((part.status >= 200 && part.status < 300) || part.status === 404) out.set(id, "ok");
    else {
      console.error(`Failed to delete thread ${id}: ${part.status} ${part.text}`);
      out.set(id, isRetryableStatus(part.status, part.text) ? "retry" : "failed");
    }
  });
  return out;
}
