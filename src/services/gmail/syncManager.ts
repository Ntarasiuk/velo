import { AsyncQueuer } from "@tanstack/pacer";
import { getGmailClient } from "./tokenManager";
import { initialSync, deltaSync, type SyncProgress } from "./sync";
import { getAccount, clearAccountHistoryId } from "../db/accounts";
import { getSetting } from "../db/settings";
import { getThreadCountForAccount, deleteAllThreadsForAccount } from "../db/threads";
import { deleteAllMessagesForAccount } from "../db/messages";
import { imapInitialSync, imapDeltaSync } from "../imap/imapSync";
import { clearAllFolderSyncStates } from "../db/folderSyncState";
import { ensureFreshToken } from "../oauth/oauthTokenManager";
import { hasCalendarSupport, getCalendarProvider } from "../calendar/providerFactory";
import { getVisibleCalendars, upsertCalendar, updateCalendarSyncToken } from "../db/calendars";
import { upsertCalendarEvent, deleteEventByRemoteId } from "../db/calendarEvents";

/** Delta syncs are one API call when idle, so short intervals are cheap. */
export const DEFAULT_SYNC_INTERVAL_SECONDS = 60;
export const SYNC_INTERVAL_SETTING = "sync_interval_seconds";

let syncIntervalMs = DEFAULT_SYNC_INTERVAL_SECONDS * 1000;
let syncAccountIds: string[] = [];
let lastSyncAt = 0;

function parseInterval(raw: string | null | undefined): number {
  const seconds = parseInt(raw ?? "", 10);
  return (seconds >= 10 ? seconds : DEFAULT_SYNC_INTERVAL_SECONDS) * 1000;
}

function armTimer(): void {
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(() => {
    runSync(syncAccountIds);
  }, syncIntervalMs);
}

/** Change how often mail is checked; applies immediately. */
export function setSyncIntervalSeconds(seconds: number): void {
  syncIntervalMs = parseInterval(String(seconds));
  if (syncTimer) armTimer();
}

export function getSyncIntervalSeconds(): number {
  return syncIntervalMs / 1000;
}

/** Check every account for new mail now. */
export function refreshMail(): Promise<void> {
  if (syncAccountIds.length === 0) return Promise.resolve();
  return runSync(syncAccountIds);
}

/** Refresh unless a sync is running or finished within the last `minAgeMs`. */
export function refreshMailIfStale(minAgeMs: number): void {
  if (!syncQueue.store.state.isIdle) return;
  if (Date.now() - lastSyncAt >= minAgeMs) void refreshMail();
}

/** Map IMAP sync phases to the SyncProgress phases the UI understands. */
function mapImapPhase(phase: string): "labels" | "threads" | "messages" | "done" {
  if (phase === "folders") return "labels";
  if (phase === "threading" || phase === "storing_threads") return "threads";
  if (phase === "messages") return "messages";
  if (phase === "done") return "done";
  return phase as "labels" | "threads" | "messages" | "done";
}

let syncTimer: ReturnType<typeof setInterval> | null = null;

export type SyncStatusCallback = (
  accountId: string,
  status: "syncing" | "done" | "error",
  progress?: SyncProgress,
  error?: string,
) => void;

let statusCallback: SyncStatusCallback | null = null;

export function onSyncStatus(cb: SyncStatusCallback): () => void {
  statusCallback = cb;
  return () => {
    statusCallback = null;
  };
}

/**
 * Run a sync for a single Gmail API account (initial or delta).
 */
async function syncGmailAccount(accountId: string): Promise<void> {
  const client = await getGmailClient(accountId);
  const account = await getAccount(accountId);

  if (!account) {
    throw new Error("Account not found");
  }

  const syncPeriodStr = await getSetting("sync_period_days");
  const syncDays = parseInt(syncPeriodStr ?? "365", 10) || 365;

  if (account.history_id) {
    // Delta sync
    try {
      await deltaSync(client, accountId, account.history_id);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err ?? "");
      if (message === "HISTORY_EXPIRED") {
        // Fallback to full sync
        await initialSync(client, accountId, syncDays, (progress) => {
          statusCallback?.(accountId, "syncing", progress);
        }, true);
      } else {
        throw err;
      }
    }
  } else {
    // First time — full initial sync
    await initialSync(client, accountId, syncDays, (progress) => {
      statusCallback?.(accountId, "syncing", progress);
    });
  }
}

/**
 * Run a sync for a single IMAP account (initial or delta).
 */
async function syncImapAccount(accountId: string): Promise<void> {
  const account = await getAccount(accountId);

  if (!account) {
    throw new Error("Account not found");
  }

  // Refresh OAuth2 token before syncing (if applicable)
  if (account.auth_method === "oauth2") {
    await ensureFreshToken(account);
  }

  const syncPeriodStr = await getSetting("sync_period_days");
  const syncDays = parseInt(syncPeriodStr ?? "365", 10) || 365;

  if (account.history_id) {
    // Delta sync — IMAP uses folder-level UID tracking
    const result = await imapDeltaSync(accountId, syncDays);

    // Recovery: if delta sync found nothing new but the DB has no threads,
    // the previous initial sync likely failed or stored data incorrectly.
    // Force a full re-sync to recover.
    if (result.messages.length === 0) {
      const threadCount = await getThreadCountForAccount(accountId);
      if (threadCount === 0) {
        console.warn(`[syncManager] IMAP delta sync returned 0 new messages and DB has 0 threads for ${accountId} — forcing full re-sync`);
        await clearAccountHistoryId(accountId);
        await clearAllFolderSyncStates(accountId);
        await imapInitialSync(accountId, syncDays, (progress) => {
          statusCallback?.(accountId, "syncing", {
            phase: mapImapPhase(progress.phase),
            current: progress.current,
            total: progress.total,
          });
        });
      }
    }
  } else {
    // First time — full initial sync
    await imapInitialSync(accountId, syncDays, (progress) => {
      statusCallback?.(accountId, "syncing", {
        phase: mapImapPhase(progress.phase),
        current: progress.current,
        total: progress.total,
      });
    });
  }
}

/**
 * Sync calendars for a single account via the CalendarProvider abstraction.
 * Discovers calendars, syncs events for each visible calendar, stores results in DB.
 */
async function syncCalendarForAccount(accountId: string): Promise<void> {
  try {
    const supported = await hasCalendarSupport(accountId);
    if (!supported) return;

    const provider = await getCalendarProvider(accountId);

    // Discover/update calendars
    const calendarInfos = await provider.listCalendars();
    for (const cal of calendarInfos) {
      await upsertCalendar({
        accountId,
        provider: provider.type,
        remoteId: cal.remoteId,
        displayName: cal.displayName,
        color: cal.color,
        isPrimary: cal.isPrimary,
      });
    }

    // Sync events for each visible calendar
    const visibleCals = await getVisibleCalendars(accountId);
    for (const cal of visibleCals) {
      try {
        const syncResult = await provider.syncEvents(cal.remote_id, cal.sync_token ?? undefined);

        // Upsert created/updated events
        for (const event of [...syncResult.created, ...syncResult.updated]) {
          await upsertCalendarEvent({
            accountId,
            googleEventId: event.remoteEventId,
            summary: event.summary,
            description: event.description,
            location: event.location,
            startTime: event.startTime,
            endTime: event.endTime,
            isAllDay: event.isAllDay,
            status: event.status,
            organizerEmail: event.organizerEmail,
            attendeesJson: event.attendeesJson,
            htmlLink: event.htmlLink,
            calendarId: cal.id,
            remoteEventId: event.remoteEventId,
            etag: event.etag,
            icalData: event.icalData,
            uid: event.uid,
          });
        }

        // Delete removed events
        for (const remoteId of syncResult.deletedRemoteIds) {
          await deleteEventByRemoteId(cal.id, remoteId);
        }

        // Update sync token
        if (syncResult.newSyncToken || syncResult.newCtag) {
          await updateCalendarSyncToken(cal.id, syncResult.newSyncToken, syncResult.newCtag);
        }
      } catch (err) {
        console.warn(`[syncManager] Calendar sync failed for ${cal.display_name ?? cal.remote_id}:`, err);
      }
    }

    // Emit event for UI update
    window.dispatchEvent(new CustomEvent("velo-calendar-sync-done"));
  } catch (err) {
    console.warn(`[syncManager] Calendar sync failed for account ${accountId}:`, err);
  }
}

/**
 * Run a sync for a single account (initial or delta).
 * Routes to Gmail or IMAP sync based on account provider.
 */
async function syncAccountInternal(accountId: string): Promise<void> {
  try {
    const account = await getAccount(accountId);

    if (!account) {
      throw new Error("Account not found");
    }

    statusCallback?.(accountId, "syncing");

    console.log(`[syncManager] Syncing account ${accountId} (provider=${account.provider}, history_id=${account.history_id ?? "null"})`);

    if (account.provider === "caldav") {
      // CalDAV-only accounts — skip email sync, only sync calendar
      await syncCalendarForAccount(accountId);
      statusCallback?.(accountId, "done");
      return;
    }

    if (account.provider === "imap") {
      await syncImapAccount(accountId);
    } else {
      await syncGmailAccount(accountId);
    }

    // Always emit "done" when an initial sync completes (clears the bar).
    // Also emit for delta syncs that fell back to initial (recovery re-sync)
    // since those emit progress via statusCallback inside syncImapAccount.
    statusCallback?.(accountId, "done");

    // Sync calendar alongside email (non-blocking — calendar errors don't affect email sync)
    syncCalendarForAccount(accountId).catch((err) => {
      console.warn(`[syncManager] Calendar sync error for ${accountId}:`, err);
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err ?? "Unknown error");
    console.error(`[syncManager] Sync failed for account ${accountId}:`, message);
    statusCallback?.(accountId, "error", undefined, message);
  }
}

interface SyncJob {
  accountId: string;
  /**
   * Runs in the queue just before this sync, so no other sync of the account can
   * interleave (e.g. a delta sync writing back the history id a reset just cleared).
   */
  prepare?: () => Promise<void>;
  done: Promise<void>;
  resolve: () => void;
}

/**
 * One account syncs at a time, in request order. An account already waiting
 * is not queued twice; one that is syncing right now is queued again so
 * changes made during its run are picked up.
 */
async function runJob(job: SyncJob): Promise<void> {
  if (job.prepare) {
    try {
      await job.prepare();
    } catch (err) {
      console.error(`[syncManager] Preparing sync failed for account ${job.accountId}:`, err);
      statusCallback?.(job.accountId, "error", undefined, err instanceof Error ? err.message : String(err));
      return;
    }
  }
  await syncAccountInternal(job.accountId);
}

const syncQueue = new AsyncQueuer<SyncJob>(runJob, {
  concurrency: 1,
  throwOnError: false,
  onSettled: (job) => {
    lastSyncAt = Date.now();
    job.resolve();
  },
});

function enqueueSync(accountId: string, prepare?: () => Promise<void>): Promise<void> {
  const waiting = syncQueue.peekPendingItems().find((j) => j.accountId === accountId);
  if (waiting) {
    if (prepare) {
      const before = waiting.prepare;
      waiting.prepare = before ? async () => { await before(); await prepare(); } : prepare;
    }
    return waiting.done;
  }
  let resolve!: () => void;
  const done = new Promise<void>((r) => (resolve = r));
  syncQueue.addItem({ accountId, prepare, done, resolve });
  return done;
}

/** Sync the accounts, queued behind any sync in progress; resolves when all of them are done. */
async function runSync(accountIds: string[]): Promise<void> {
  await Promise.all(accountIds.map((id) => enqueueSync(id)));
}

/**
 * Run sync for a single account, queuing if already running.
 */
export async function syncAccount(accountId: string): Promise<void> {
  return runSync([accountId]);
}

/**
 * Start the background sync timer for all accounts.
 * When `skipImmediateSync` is true the first periodic sync is deferred to the
 * next interval tick — useful when the caller already triggered a sync for a
 * newly-added account and doesn't want existing accounts to block it.
 */
export function startBackgroundSync(accountIds: string[], skipImmediateSync = false): void {
  stopBackgroundSync();
  syncAccountIds = accountIds;

  if (!skipImmediateSync) {
    // Immediate sync
    runSync(accountIds);
  }

  // Periodic sync
  armTimer();
  void getSetting(SYNC_INTERVAL_SETTING).then((raw) => {
    const ms = parseInterval(raw);
    if (ms === syncIntervalMs) return;
    syncIntervalMs = ms;
    if (syncTimer) armTimer();
  });
}

/**
 * Stop the background sync timer.
 */
export function stopBackgroundSync(): void {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
}

/**
 * Trigger an immediate sync for all provided accounts.
 * Waits for completion even if a background sync is in progress.
 */
export async function triggerSync(accountIds: string[]): Promise<void> {
  await runSync(accountIds);
}

/**
 * Clear history IDs and perform a full re-sync for all provided accounts.
 * This re-downloads all threads from scratch.
 */
export async function forceFullSync(accountIds: string[]): Promise<void> {
  // Cleared inside the queue: a sync already running would otherwise write its history id back.
  await Promise.all(accountIds.map((id) => enqueueSync(id, () => clearAccountHistoryId(id))));
}

/**
 * Delete all local data for a single account and re-sync from scratch.
 * Removes all threads, messages, history ID, and IMAP folder sync states,
 * then runs a fresh initial sync.
 */
export async function resyncAccount(accountId: string): Promise<void> {
  // Wiped inside the queue: a sync already running would otherwise write its history id
  // back after the wipe, and the account would then only get new mail, never the old.
  await enqueueSync(accountId, async () => {
    await deleteAllThreadsForAccount(accountId);
    await deleteAllMessagesForAccount(accountId);
    await clearAccountHistoryId(accountId);
    await clearAllFolderSyncStates(accountId);
  });
}
