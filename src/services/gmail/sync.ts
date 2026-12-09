import { MAX_CONCURRENT_CALLS } from "./concurrency";
import type { GmailClient, GmailThread } from "./client";
import { parseGmailMessage, type ParsedMessage } from "./messageParser";
import { deleteLabel, getLabelsForAccount, upsertLabel } from "../db/labels";
import { upsertThread, setThreadLabels, pruneThreadsNotIn, getExistingThreadIds } from "../db/threads";
import { applyHistoryDelta, collectHistory, removeLabelFromStoredMessages, storeParsedMessage } from "./history";
import { createConcurrencyLimit } from "@/utils/pacer";
import { getLabelsHistoryId, updateGmailSyncState } from "../db/accounts";
import { clearAllMessageLabelIds } from "../db/messages";
import { shouldNotifyForMessage, queueNewEmailNotification } from "../notifications/notificationManager";
import { applyFiltersToMessages } from "../filters/filterEngine";
import { getSetting } from "../db/settings";
import { getMutedThreadIds } from "../db/threads";
import { shouldNotifyThread } from "../db/threadExtras";
import { senderMayNotify } from "../screener/screener";
import { getThreadCategory } from "../db/threadCategories";
import { getVipSenders } from "../db/notificationVips";
import { getPendingOpsForResource } from "../db/pendingOperations";

async function loadAutoArchiveCategories(): Promise<Set<string>> {
  const raw = await getSetting("auto_archive_categories");
  if (!raw) return new Set();
  return new Set(raw.split(",").map((s) => s.trim()).filter(Boolean));
}

export interface SyncProgress {
  phase: "labels" | "threads" | "messages" | "done";
  current: number;
  total: number;
}

export type SyncProgressCallback = (progress: SyncProgress) => void;

/**
 * Rule-based categorization for an inbox thread: sets its category unless it
 * was categorized by hand, auto-archives it when its category is set to, and
 * holds it for a bundle's delivery schedule. Removes INBOX from `labelIds`
 * when it archived the thread. Returns true when it did.
 */
async function categorizeInboxThread(
  accountId: string,
  threadId: string,
  labelIds: Set<string>,
  last: { fromAddress: string | null; listUnsubscribe: string | null },
  client?: GmailClient,
  autoArchiveCategories?: Set<string>,
): Promise<boolean> {
  if (!labelIds.has("INBOX")) return false;
  const { getThreadCategoryWithManual, setThreadCategory } = await import("@/services/db/threadCategories");
  const existing = await getThreadCategoryWithManual(accountId, threadId);
  // Skip if manually categorized
  if (existing && existing.isManual) return false;

  const { categorizeByRules } = await import("@/services/categorization/ruleEngine");
  const category = categorizeByRules({
    labelIds: [...labelIds],
    fromAddress: last.fromAddress,
    listUnsubscribe: last.listUnsubscribe,
  });
  await setThreadCategory(accountId, threadId, category, false);

  let archived = false;
  // Auto-archive if category matches
  if (client && autoArchiveCategories && autoArchiveCategories.has(category) && category !== "Primary") {
    try {
      await client.modifyThread(threadId, undefined, ["INBOX"]);
      labelIds.delete("INBOX");
      await setThreadLabels(accountId, threadId, [...labelIds]);
      archived = true;
    } catch (err) {
      console.error(`Failed to auto-archive thread ${threadId}:`, err);
    }
  }

  // Hold thread if delivery schedule is active for this category
  if (category !== "Primary") {
    try {
      const { getBundleRule, holdThread, getNextDeliveryTime } = await import("@/services/db/bundleRules");
      const rule = await getBundleRule(accountId, category);
      if (rule?.delivery_enabled && rule.delivery_schedule) {
        const schedule = JSON.parse(rule.delivery_schedule);
        const heldUntil = getNextDeliveryTime(schedule);
        await holdThread(accountId, threadId, category, heldUntil);
      }
    } catch (err) {
      console.error(`Failed to check bundle rule for thread ${threadId}:`, err);
    }
  }
  return archived;
}

/**
 * Store a fetched thread's data (messages, labels, attachments) into the local DB.
 * Optionally pass autoArchiveCategories and client to enable auto-archiving.
 * Returns the thread's labels as stored.
 */
async function processAndStoreThread(
  thread: { id: string },
  accountId: string,
  parsedMessages: ParsedMessage[],
  client?: GmailClient,
  autoArchiveCategories?: Set<string>,
): Promise<string[]> {
  const lastMessage = parsedMessages[parsedMessages.length - 1]!;
  const firstMessage = parsedMessages[0]!;

  const allLabelIds = new Set<string>();
  for (const msg of parsedMessages) {
    for (const lid of msg.labelIds) {
      allLabelIds.add(lid);
    }
  }

  const isRead = parsedMessages.every((m) => m.isRead);
  const isStarred = parsedMessages.some((m) => m.isStarred);
  const isImportant = allLabelIds.has("IMPORTANT");
  const hasAttachments = parsedMessages.some((m) => m.hasAttachments);

  await upsertThread({
    id: thread.id,
    accountId,
    subject: firstMessage.subject,
    snippet: lastMessage.snippet,
    lastMessageAt: lastMessage.date,
    messageCount: parsedMessages.length,
    isRead,
    isStarred,
    isImportant,
    hasAttachments,
  });

  await setThreadLabels(accountId, thread.id, [...allLabelIds]);

  const archived = await categorizeInboxThread(
    accountId,
    thread.id,
    allLabelIds,
    { fromAddress: lastMessage.fromAddress, listUnsubscribe: lastMessage.listUnsubscribe },
    client,
    autoArchiveCategories,
  );

  await Promise.all(parsedMessages.map((parsed) =>
    storeParsedMessage(
      accountId,
      archived ? { ...parsed, labelIds: parsed.labelIds.filter((l) => l !== "INBOX") } : parsed,
    ),
  ));
  return [...allLabelIds];
}

/**
 * Sync all labels for an account.
 */
export async function syncLabels(
  client: GmailClient,
  accountId: string,
): Promise<void> {
  const response = await client.listLabels();
  // Drop labels deleted in Gmail (system labels are never deleted there).
  const live = new Set(response.labels.map((l) => l.id));
  const stale = (await getLabelsForAccount(accountId)).filter((l) => !live.has(l.id));
  await Promise.all(stale.map((l) => deleteLabel(accountId, l.id)));
  await Promise.all(response.labels.map((label) =>
    upsertLabel({
      id: label.id,
      accountId,
      name: label.name,
      type: label.type,
      colorBg: label.color?.backgroundColor ?? null,
      colorFg: label.color?.textColor ?? null,
    }),
  ));
}

/** Thread ids per threads.list page during initial sync (the API's maximum). */
const LIST_PAGE_SIZE = 500;
/** Threads per HTTP batch request: the most calls an account may have in flight (see ./concurrency). */
const THREAD_BATCH_SIZE = MAX_CONCURRENT_CALLS;
/** HTTP batch requests in flight at once during initial sync. */
const INITIAL_SYNC_BATCHES_IN_FLIGHT = 2;
/** Rounds of retrying threads whose download failed, and the wait before the first (it grows). */
const INITIAL_SYNC_RETRY_ROUNDS = 3;
let INITIAL_SYNC_RETRY_WAIT_MS = 20_000;
/** For tests. */
export function setInitialSyncRetryWaitMs(ms: number): void {
  INITIAL_SYNC_RETRY_WAIT_MS = ms;
}

/**
 * Perform an initial full sync: fetch all threads from the last N days.
 *
 * Thread ids are listed 500 at a time and fetched in full 50 per HTTP batch
 * request while later pages are still being listed, so the newest threads
 * land first. Every fetch counts against the account's per-second budget.
 */
export async function initialSync(
  client: GmailClient,
  accountId: string,
  daysBack = 365,
  onProgress?: SyncProgressCallback,
  /** Re-sync over existing data: remove local threads Gmail no longer has. */
  prune = false,
): Promise<void> {
  // Phase 1: Sync labels
  onProgress?.({ phase: "labels", current: 0, total: 1 });
  await syncLabels(client, accountId);
  onProgress?.({ phase: "labels", current: 1, total: 1 });

  // Phase 2: List thread ids, fetching each page's threads as it arrives
  const afterDate = new Date();
  afterDate.setDate(afterDate.getDate() - daysBack);
  const afterStr = `${afterDate.getFullYear()}/${afterDate.getMonth() + 1}/${afterDate.getDate()}`;

  // Load auto-archive categories once for the whole sync
  const autoArchiveCategories = await loadAutoArchiveCategories();

  // Start delta sync from before the listing, so changes made while it runs are replayed, not lost.
  const { historyId } = await client.getProfile();
  let listed = 0;
  let stored = 0;
  const failedIds = new Set<string>();
  const listedIds = new Set<string>();
  let listingDone = false;
  const inFlight = createConcurrencyLimit(INITIAL_SYNC_BATCHES_IN_FLIGHT);

  const fetchThreads = async (ids: string[]): Promise<void> => {
    const parts = await client.batch<GmailThread>(
      ids.map((id) => ({ method: "GET" as const, path: `/threads/${encodeURIComponent(id)}?format=full` })),
    );
    await parallelLimit(
      parts.map((part, i) => async () => {
        const id = ids[i]!;
        try {
          // Deleted since it was listed: nothing to store.
          if (part.status === 404) return;
          if (part.status !== 200 || !part.body) {
            throw new Error(`Gmail API error: ${part.status} ${part.text}`);
          }
          const thread = part.body;
          if (!thread.messages || thread.messages.length === 0) return;
          const parsedMessages = thread.messages.map(parseGmailMessage);
          await processAndStoreThread(thread, accountId, parsedMessages, client, autoArchiveCategories);
          failedIds.delete(id);
        } catch (err) {
          console.error(`Failed to sync thread ${id}:`, err);
          failedIds.add(id);
        } finally {
          onProgress?.({
            phase: "messages",
            current: ++stored,
            total: listingDone ? listed : listed + LIST_PAGE_SIZE, // estimate while listing
          });
        }
      }),
      10,
    );
  };

  const batches: Promise<void>[] = [];
  let pageToken: string | undefined;
  onProgress?.({ phase: "threads", current: 0, total: 0 });

  do {
    const response = await client.listThreads({
      maxResults: LIST_PAGE_SIZE,
      pageToken,
      q: `after:${afterStr}`,
      fields: "threads/id,nextPageToken",
    });

    const pageIds = (response.threads ?? []).map((t) => t.id);
    listed += pageIds.length;
    for (const id of pageIds) listedIds.add(id);
    // Resuming a full sync that stopped part way: threads it already stored are not fetched again.
    const have = prune ? new Set<string>() : await getExistingThreadIds(accountId, pageIds);
    const ids = pageIds.filter((id) => !have.has(id));
    stored += pageIds.length - ids.length;
    for (let i = 0; i < ids.length; i += THREAD_BATCH_SIZE) {
      const chunk = ids.slice(i, i + THREAD_BATCH_SIZE);
      batches.push(inFlight(() => fetchThreads(chunk)));
    }

    pageToken = response.nextPageToken;
    if (stored === 0) {
      onProgress?.({
        phase: "threads",
        current: listed,
        total: listed + (pageToken ? LIST_PAGE_SIZE : 0), // estimate
      });
    }
  } while (pageToken);
  listingDone = true;

  await Promise.all(batches);

  // Retry what failed (usually rate limiting), smaller and slower each round.
  for (let round = 0; round < INITIAL_SYNC_RETRY_ROUNDS && failedIds.size > 0; round++) {
    await new Promise((r) => setTimeout(r, INITIAL_SYNC_RETRY_WAIT_MS * (round + 1)));
    const retry = [...failedIds];
    stored -= retry.length;
    for (let i = 0; i < retry.length; i += 10) await fetchThreads(retry.slice(i, i + 10));
  }
  const failed = failedIds.size;

  // The listing covers the sync window and excludes Trash and Spam: remove threads in that window it
  // didn't return. Skipped if a fetch failed, so a partial run never deletes.
  if (prune && failed === 0) {
    const removed = await pruneThreadsNotIn(accountId, listedIds, afterDate.getTime());
    if (removed > 0) console.info(`[initialSync] removed ${removed} thread(s) deleted in Gmail`);
  }

  // Not marked synced while threads are missing: delta sync would never fetch them. The next
  // sync runs this again, skipping the threads stored so far.
  if (failed > 0) {
    throw new Error(`Full sync incomplete: ${failed} of ${listed} conversations could not be downloaded yet; it will continue on the next sync.`);
  }

  // Store the latest history ID for delta sync
  await updateGmailSyncState(accountId, historyId);

  onProgress?.({
    phase: "done",
    current: listed,
    total: listed,
  });
}

/**
 * Process a batch of promises with limited concurrency.
 */
async function parallelLimit<T>(
  tasks: (() => Promise<T>)[],
  limit: number,
): Promise<T[]> {
  const results: T[] = [];
  let index = 0;

  async function next(): Promise<void> {
    while (index < tasks.length) {
      const i = index++;
      results[i] = await tasks[i]!();
    }
  }

  const workers = Array.from({ length: Math.min(limit, tasks.length) }, () => next());
  await Promise.all(workers);
  return results;
}

/**
 * Delta sync: apply changes since the last sync from the history API.
 * Label changes and deletions are applied locally; only new messages are
 * fetched (see history.ts).
 */
export async function deltaSync(
  client: GmailClient,
  accountId: string,
  lastHistoryId: string,
): Promise<void> {
  try {
    // Stored message labels are only current if this code ran the last sync. A
    // build without them may have moved the history id on; then re-read labels
    // as threads change instead of applying changes onto stale ones.
    if ((await getLabelsHistoryId(accountId)) !== lastHistoryId) {
      await clearAllMessageLabelIds(accountId);
    }

    const delta = await collectHistory(client, lastHistoryId);

    if (delta.threads.size === 0) {
      await updateGmailSyncState(accountId, delta.historyId);
      return;
    }

    // Load settings once for the whole sync cycle
    const autoArchiveCategories = await loadAutoArchiveCategories();
    const mutedThreadIds = await getMutedThreadIds(accountId);
    const smartNotifications = (await getSetting("smart_notifications")) !== "false";
    const notifyCategories = new Set(
      ((await getSetting("notify_categories")) ?? "Primary").split(",").map((s) => s.trim()).filter(Boolean),
    );
    const vipSenders = smartNotifications ? await getVipSenders(accountId) : new Set<string>();
    const newInboxMessageIds = delta.newInboxMessageIds;
    const incomplete = new Set<string>();

    await applyHistoryDelta(client, accountId, delta, {
      onIncomplete: (threadId) => incomplete.add(threadId),
      // Skip metadata overwrite for threads with pending local changes
      hasPendingLocalChanges: async (threadId) =>
        (await getPendingOpsForResource(accountId, threadId)).length > 0,

      storeFullThread: (thread, parsed) =>
        processAndStoreThread(thread, accountId, parsed, client, autoArchiveCategories),

      afterThread: async ({ threadId, plan, labelIds, fetched, lastFromAddress, lastListUnsubscribe }) => {
        const labels = new Set(labelIds);

        // A full fetch categorized the thread while storing it; do the same for threads updated in place.
        if (plan !== "full") {
          const archived = await categorizeInboxThread(
            accountId,
            threadId,
            labels,
            { fromAddress: lastFromAddress, listUnsubscribe: lastListUnsubscribe },
            client,
            autoArchiveCategories,
          );
          if (archived) await removeLabelFromStoredMessages(accountId, threadId, "INBOX");
        }

        // Auto-archive muted threads that reappear in INBOX
        if (mutedThreadIds.has(threadId) && labels.has("INBOX")) {
          try {
            await client.modifyThread(threadId, undefined, ["INBOX"]);
            labels.delete("INBOX");
            await setThreadLabels(accountId, threadId, [...labels]);
            await removeLabelFromStoredMessages(accountId, threadId, "INBOX");
          } catch (err) {
            console.error(`Failed to auto-archive muted thread ${threadId}:`, err);
          }
        }

        // Send desktop notifications for new unread inbox messages (smart-filtered)
        // Skip notifications for muted threads
        for (const parsed of fetched) {
          if (newInboxMessageIds.has(parsed.id) && !mutedThreadIds.has(threadId)) {
            const fromAddr = parsed.fromAddress ?? undefined;
            // A thread the user asked to hear about always notifies; a sender the Screener has not let in never does.
            const wanted = await shouldNotifyThread(accountId, threadId);
            if (wanted || ((await senderMayNotify(fromAddr)) && shouldNotifyForMessage(smartNotifications, notifyCategories, vipSenders, await getThreadCategory(accountId, threadId), fromAddr))) {
              const sender = parsed.fromName ?? parsed.fromAddress ?? "Unknown";
              queueNewEmailNotification(
                sender,
                parsed.subject ?? "",
                parsed.threadId,
                accountId,
                fromAddr,
              );
            }
          }
        }

        // Apply filters to new inbox messages in this thread
        const newMessages = fetched.filter((m) => newInboxMessageIds.has(m.id));
        if (newMessages.length > 0) {
          try {
            await applyFiltersToMessages(accountId, newMessages);
          } catch (err) {
            console.error(`Failed to apply filters to thread ${threadId}:`, err);
          }

          // Apply smart labels (fire-and-forget, non-blocking)
          import("@/services/smartLabels/smartLabelManager")
            .then(({ applySmartLabelsToMessages }) => applySmartLabelsToMessages(accountId, newMessages))
            .catch((err) => console.error("Smart label error:", err));
        }
      },
    });

    // A thread that failed to fetch would never be fetched again once the history id moves past it:
    // keep the old id so the next sync replays these changes (applying them again is harmless).
    if (incomplete.size > 0) {
      console.warn(`[deltaSync] ${incomplete.size} thread(s) incomplete; history id kept for a retry`);
    } else {
      await updateGmailSyncState(accountId, delta.historyId);
    }

    // Fire-and-forget AI categorization for new threads
    import("@/services/ai/categorizationManager")
      .then(({ categorizeNewThreads }) => categorizeNewThreads(accountId))
      .catch((err) => console.error("Categorization error:", err));
  } catch (err) {
    // historyId might be too old — need full re-sync
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("404") || message.includes("historyId")) {
      console.warn("History ID expired, triggering full re-sync");
      throw new Error("HISTORY_EXPIRED");
    }
    throw err;
  }
}
