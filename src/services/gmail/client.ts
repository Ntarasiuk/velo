import { refreshAccessToken, type TokenResponse } from "./auth";
import { getDb } from "../db/connection";
import { encryptValue } from "@/utils/crypto";
import { getCurrentUnixTimestamp } from "@/utils/timestamp";
import { acquireCallSlots } from "../gmailPacing";
import { fetchWithTimeout } from "@/utils/fetchWithTimeout";
import { acquireConcurrentCalls, concurrentCallLimit, reportCallsOk, reportConcurrencyLimited } from "./concurrency";
import {
  BATCH_ENDPOINT,
  BATCH_MAX_CALLS,
  buildBatchBody,
  isRetryableStatus,
  newBoundary,
  parseBatchResponse,
  retryDelayMs,
  type BatchCall,
  type BatchPart,
} from "./batch";

const GMAIL_API_BASE = "https://www.googleapis.com/gmail/v1";
const MAX_RETRY_ATTEMPTS = 3;
const INITIAL_BACKOFF_MS = 1000;
/** messages.batchModify takes at most 1000 ids per call. */
export const BATCH_MODIFY_MAX_IDS = 1000;
/** Attempts per call inside an HTTP batch (rate-limit and server errors are retried). */
const BATCH_MAX_ATTEMPTS = 4;
/**
 * messages.batchModify costs 50 quota units against threads.modify's 10, so it
 * takes five calls' worth of the account's per-second budget.
 */
const BATCH_MODIFY_SLOTS = 5;

/** Gmail reports per-user quota exhaustion as 403 with one of these reasons. */
const RATE_LIMIT_403 = /ratelimitexceeded|userratelimitexceeded|resource_exhausted/i;

export type { BatchCall, BatchPart } from "./batch";

interface TokenInfo {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

/**
 * Gmail API client with automatic token refresh.
 */
export class GmailClient {
  private accountId: string;
  private clientId: string;
  private clientSecret?: string;
  private tokenInfo: TokenInfo;
  private refreshPromise: Promise<void> | null = null;

  private tokenFetcher?: () => Promise<{ access_token: string; expires_in: number }>;

  /**
   * @param tokenFetcher replaces the refresh-token exchange, e.g. for
   * service accounts that mint a fresh token instead of refreshing one.
   */
  constructor(
    accountId: string,
    clientId: string,
    tokenInfo: TokenInfo,
    clientSecret?: string,
    tokenFetcher?: () => Promise<{ access_token: string; expires_in: number }>,
  ) {
    this.accountId = accountId;
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.tokenInfo = tokenInfo;
    this.tokenFetcher = tokenFetcher;
  }

  private async getValidToken(): Promise<string> {
    const now = getCurrentUnixTimestamp();
    // Refresh if token expires within 5 minutes
    if (this.tokenInfo.expiresAt - now < 300) {
      // Mutex: only one refresh at a time; concurrent callers await the same promise
      if (!this.refreshPromise) {
        this.refreshPromise = this.refreshToken().finally(() => {
          this.refreshPromise = null;
        });
      }
      await this.refreshPromise;
    }
    return this.tokenInfo.accessToken;
  }

  private async refreshToken(): Promise<void> {
    const tokens: Pick<TokenResponse, "access_token" | "expires_in"> = this.tokenFetcher
      ? await this.tokenFetcher()
      : await refreshAccessToken(
          this.tokenInfo.refreshToken,
          this.clientId,
          this.clientSecret,
        );

    const expiresAt = getCurrentUnixTimestamp() + tokens.expires_in;

    this.tokenInfo = {
      accessToken: tokens.access_token,
      refreshToken: this.tokenInfo.refreshToken,
      expiresAt,
    };

    // Persist the new token (encrypted)
    const db = await getDb();
    const encAccessToken = await encryptValue(tokens.access_token);
    await db.execute(
      "UPDATE accounts SET access_token = $1, token_expires_at = $2, updated_at = unixepoch() WHERE id = $3",
      [encAccessToken, expiresAt, this.accountId],
    );
  }

  /** Base wait between retries of a batch's failed calls. Tests set it to 0. */
  static retryBaseMs = INITIAL_BACKOFF_MS;

  /**
   * Fetch with automatic retry on rate limits: 429, or 403 with a
   * rateLimitExceeded reason (how Gmail reports per-user quota).
   * Uses Retry-After header when available, otherwise exponential backoff.
   */
  private async fetchWithRetry(
    url: string,
    options: RequestInit,
  ): Promise<Response> {
    let lastResponse: Response | undefined;
    for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt++) {
      const response = await fetchWithTimeout(url, options);
      if (response.status !== 429 && !(await isRateLimited403(response))) return response;

      lastResponse = response;
      if (attempt === MAX_RETRY_ATTEMPTS - 1) break;

      const retryAfter = response.headers.get("Retry-After");
      const delayMs = retryAfter
        ? parseInt(retryAfter, 10) * 1000
        : INITIAL_BACKOFF_MS * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    return lastResponse!;
  }

  async request<T>(
    path: string,
    options: RequestInit = {},
  ): Promise<T> {
    const token = await this.getValidToken();
    const url = path.startsWith("http")
      ? path
      : `${GMAIL_API_BASE}/users/me${path}`;

    const response = await this.fetchWithRetry(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...options.headers,
      },
    });

    if (response.status === 401) {
      // Token might have been revoked — force refresh through the mutex
      await this.forceRefresh();
      const retryToken = this.tokenInfo.accessToken;
      const retry = await this.fetchWithRetry(url, {
        ...options,
        headers: {
          Authorization: `Bearer ${retryToken}`,
          "Content-Type": "application/json",
          ...options.headers,
        },
      });
      if (!retry.ok) {
        throw new Error(`Gmail API error: ${retry.status} ${await retry.text()}`);
      }
      if (retry.status === 204) return undefined as T;
      return retry.json();
    }

    if (!response.ok) {
      throw new Error(
        `Gmail API error: ${response.status} ${await response.text()}`,
      );
    }

    if (response.status === 204) return undefined as T;
    return response.json();
  }

  /** Refresh the token now; concurrent callers share one refresh. */
  private async forceRefresh(): Promise<void> {
    if (!this.refreshPromise) {
      this.refreshPromise = this.refreshToken().finally(() => {
        this.refreshPromise = null;
      });
    }
    await this.refreshPromise;
  }

  /** Send one HTTP batch; refreshes the token once on 401. */
  private async sendBatch(calls: BatchCall[]): Promise<{ status: number; parts: BatchPart[]; text: string; retryAfter: string | null }> {
    const boundary = newBoundary();
    const body = buildBatchBody(calls, boundary);
    const send = async (token: string) =>
      fetchWithTimeout(BATCH_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": `multipart/mixed; boundary=${boundary}`,
        },
        body,
      });
    let response = await send(await this.getValidToken());
    if (response.status === 401) {
      await this.forceRefresh();
      response = await send(this.tokenInfo.accessToken);
    }
    const text = await response.text();
    if (!response.ok) return { status: response.status, parts: [], text, retryAfter: response.headers.get("Retry-After") };
    return {
      status: response.status,
      parts: parseBatchResponse(text, response.headers.get("Content-Type"), calls.length),
      text,
      retryAfter: null,
    };
  }

  /**
   * Run many calls through Gmail's HTTP batch endpoint, at most 50 per
   * request. Every inner call takes a slot of the account's per-second budget
   * (see gmailPacing). Calls that fail with a rate limit or server error are
   * retried with backoff; the rest come back with their own status.
   * Resolves with one part per call, in call order; never throws for a
   * failed call (status 0 means no response arrived for it).
   */
  async batch<T = unknown>(calls: BatchCall[]): Promise<BatchPart<T>[]> {
    const results: BatchPart<T>[] = new Array(calls.length);
    {
      let pending = calls.map((_, i) => i);

      for (let attempt = 1; pending.length > 0; attempt++) {
        const last = attempt >= BATCH_MAX_ATTEMPTS;
        let retryAfter: string | null = null;
        const next: number[] = [];
        // Sent in groups no larger than the account's concurrency window (see ./concurrency).
        for (let at = 0; at < pending.length; ) {
          const group = pending.slice(at, at + Math.min(BATCH_MAX_CALLS, concurrentCallLimit(this.accountId)));
          at += group.length;
          const release = await acquireConcurrentCalls(this.accountId, group.length);
          let outcome: Awaited<ReturnType<GmailClient["sendBatch"]>>;
          try {
            await acquireCallSlots(this.accountId, group.length);
            outcome = await this.sendBatch(group.map((i) => calls[i]!));
          } catch (err) {
            // Network failure: nothing came back for any call.
            const message = err instanceof Error ? err.message : String(err);
            outcome = { status: 0, parts: [], text: message, retryAfter: null };
          } finally {
            release();
          }
          retryAfter = retryAfter ?? outcome.retryAfter;
          let limited = outcome.status === 429;
          if (outcome.parts.length === 0) {
            // The whole request failed; every call shares its status.
            const part: BatchPart<T> = { status: outcome.status, headers: {}, body: undefined, text: outcome.text };
            const retry = !last && isRetryableStatus(outcome.status, outcome.text);
            for (const i of group) {
              results[i] = part;
              if (retry) next.push(i);
            }
          } else {
            group.forEach((i, j) => {
              const part = outcome.parts[j] as BatchPart<T>;
              results[i] = part;
              if (part.status === 429) limited = true;
              if (!last && isRetryableStatus(part.status, part.text)) {
                next.push(i);
                retryAfter = retryAfter ?? part.headers["retry-after"] ?? null;
              }
            });
          }
          if (limited) reportConcurrencyLimited(this.accountId);
          else reportCallsOk(this.accountId);
        }
        pending = next;
        if (pending.length > 0) {
          await new Promise((r) => setTimeout(r, retryDelayMs(attempt, GmailClient.retryBaseMs, retryAfter)));
        }
      }
    }
    return results;
  }

  /**
   * Add and remove labels on many messages: one messages.batchModify call per
   * 1000 ids. Calls run one after another; throws on the first that fails
   * (after the usual rate-limit retries).
   */
  async batchModifyMessages(
    ids: string[],
    addLabelIds: string[] = [],
    removeLabelIds: string[] = [],
    onChunk?: (done: number, total: number) => void,
  ): Promise<void> {
    for (let start = 0; start < ids.length; start += BATCH_MODIFY_MAX_IDS) {
      const chunk = ids.slice(start, start + BATCH_MODIFY_MAX_IDS);
      await acquireCallSlots(this.accountId, BATCH_MODIFY_SLOTS);
      const body: Record<string, string[]> = { ids: chunk };
      if (addLabelIds.length > 0) body.addLabelIds = addLabelIds;
      if (removeLabelIds.length > 0) body.removeLabelIds = removeLabelIds;
      await this.request("/messages/batchModify", { method: "POST", body: JSON.stringify(body) });
      onChunk?.(start + chunk.length, ids.length);
    }
  }

  async getProfile(): Promise<{ emailAddress: string; messagesTotal: number; threadsTotal: number; historyId: string }> {
    return this.request("/profile");
  }

  async listLabels(): Promise<{ labels: GmailLabel[] }> {
    return this.request("/labels");
  }

  async listThreads(params: {
    labelIds?: string[];
    maxResults?: number;
    pageToken?: string;
    q?: string;
    /** Partial response, e.g. "threads/id,nextPageToken" when only ids are needed. */
    fields?: string;
  } = {}): Promise<{ threads?: GmailThreadStub[]; nextPageToken?: string; resultSizeEstimate?: number }> {
    const searchParams = new URLSearchParams();
    if (params.labelIds) searchParams.set("labelIds", params.labelIds.join(","));
    if (params.maxResults) searchParams.set("maxResults", String(params.maxResults));
    if (params.pageToken) searchParams.set("pageToken", params.pageToken);
    if (params.q) searchParams.set("q", params.q);
    if (params.fields) searchParams.set("fields", params.fields);
    const qs = searchParams.toString();
    return this.request(`/threads${qs ? `?${qs}` : ""}`);
  }

  async getThread(threadId: string, format: "full" | "metadata" | "minimal" = "full"): Promise<GmailThread> {
    return this.request(`/threads/${threadId}?format=${format}`);
  }

  async getMessage(messageId: string, format: "full" | "metadata" | "minimal" | "raw" = "full"): Promise<GmailMessage> {
    return this.request(`/messages/${messageId}?format=${format}`);
  }

  async modifyThread(threadId: string, addLabelIds?: string[], removeLabelIds?: string[]): Promise<GmailThread> {
    return this.request(`/threads/${threadId}/modify`, {
      method: "POST",
      body: JSON.stringify({ addLabelIds, removeLabelIds }),
    });
  }

  async getHistory(
    startHistoryId: string,
    historyTypes: string[] = ["messageAdded", "messageDeleted", "labelAdded", "labelRemoved"],
    pageToken?: string,
    options: { maxResults?: number; fields?: string } = {},
  ): Promise<{
    history?: GmailHistoryItem[];
    historyId: string;
    nextPageToken?: string;
  }> {
    const params = new URLSearchParams({ startHistoryId });
    for (const ht of historyTypes) {
      params.append("historyTypes", ht);
    }
    if (pageToken) {
      params.set("pageToken", pageToken);
    }
    if (options.maxResults) params.set("maxResults", String(options.maxResults));
    if (options.fields) params.set("fields", options.fields);
    return this.request(`/history?${params.toString()}`);
  }

  /**
   * Create a new user label.
   */
  async createLabel(name: string, color?: { textColor: string; backgroundColor: string }): Promise<GmailLabel> {
    const body: Record<string, unknown> = {
      name,
      labelListVisibility: "labelShow",
      messageListVisibility: "show",
    };
    if (color) body.color = color;
    return this.request("/labels", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  /**
   * Update an existing label's name and/or color.
   */
  async updateLabel(labelId: string, updates: { name?: string; color?: { textColor: string; backgroundColor: string } | null }): Promise<GmailLabel> {
    const body: Record<string, unknown> = {};
    if (updates.name !== undefined) body.name = updates.name;
    if (updates.color !== undefined) body.color = updates.color;
    return this.request(`/labels/${labelId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
  }

  /**
   * Delete a user label.
   */
  async deleteLabel(labelId: string): Promise<void> {
    const token = await this.getValidToken();
    const url = `${GMAIL_API_BASE}/users/me/labels/${labelId}`;
    const response = await fetchWithTimeout(url, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new Error(`Gmail API error: ${response.status} ${await response.text()}`);
    }
  }

  /**
   * Permanently delete a thread (cannot be undone).
   * Used when deleting from Trash.
   */
  async deleteThread(threadId: string): Promise<void> {
    const token = await this.getValidToken();
    const url = `${GMAIL_API_BASE}/users/me/threads/${threadId}`;
    const response = await fetchWithTimeout(url, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new Error(`Gmail API error: ${response.status} ${await response.text()}`);
    }
  }

  /**
   * Send an email via Gmail API.
   * Accepts a raw RFC 2822 message encoded as base64url.
   */
  async sendMessage(raw: string, threadId?: string): Promise<GmailMessage> {
    const body: Record<string, string> = { raw };
    if (threadId) body.threadId = threadId;
    return this.request("/messages/send", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  /**
   * Fetch a message attachment's binary data.
   * Returns base64url-encoded data.
   */
  async getAttachment(messageId: string, attachmentId: string): Promise<{ attachmentId: string; size: number; data: string }> {
    return this.request(`/messages/${messageId}/attachments/${attachmentId}`);
  }

  /**
   * Create a draft in Gmail.
   */
  async createDraft(raw: string, threadId?: string): Promise<{ id: string; message: GmailMessage }> {
    const message: Record<string, string> = { raw };
    if (threadId) message.threadId = threadId;
    return this.request("/drafts", {
      method: "POST",
      body: JSON.stringify({ message }),
    });
  }

  /**
   * Update an existing draft.
   */
  async updateDraft(draftId: string, raw: string, threadId?: string): Promise<{ id: string; message: GmailMessage }> {
    const message: Record<string, string> = { raw };
    if (threadId) message.threadId = threadId;
    return this.request(`/drafts/${draftId}`, {
      method: "PUT",
      body: JSON.stringify({ message }),
    });
  }

  /**
   * Delete a draft.
   */
  async deleteDraft(draftId: string): Promise<void> {
    await this.request(`/drafts/${draftId}`, { method: "DELETE" });
  }

  /**
   * List drafts. Returns draft stubs with draft ID and message ID/threadId.
   */
  async listDrafts(): Promise<{ id: string; message: { id: string; threadId: string } }[]> {
    const resp = await this.request<{ drafts?: { id: string; message: { id: string; threadId: string } }[] }>(
      "/drafts?maxResults=500&fields=drafts(id,message(id,threadId))",
    );
    return resp.drafts ?? [];
  }
}

async function isRateLimited403(response: Response): Promise<boolean> {
  if (response.status !== 403 || typeof response.clone !== "function") return false;
  try {
    return RATE_LIMIT_403.test(await response.clone().text());
  } catch {
    return false;
  }
}

// Gmail API types
export interface GmailLabel {
  id: string;
  name: string;
  type: "system" | "user";
  messageListVisibility?: "show" | "hide";
  labelListVisibility?: "labelShow" | "labelShowIfUnread" | "labelHide";
  messagesTotal?: number;
  messagesUnread?: number;
  threadsTotal?: number;
  threadsUnread?: number;
  color?: { textColor: string; backgroundColor: string };
}

export interface GmailThreadStub {
  id: string;
  snippet: string;
  historyId: string;
}

export interface GmailThread {
  id: string;
  historyId: string;
  messages: GmailMessage[];
}

export interface GmailMessage {
  id: string;
  threadId: string;
  /** Absent when the message has no labels. */
  labelIds?: string[];
  snippet: string;
  historyId: string;
  internalDate: string;
  payload: GmailMessagePart;
  sizeEstimate: number;
}

export interface GmailMessagePart {
  partId: string;
  mimeType: string;
  filename: string;
  headers: GmailHeader[];
  body: { attachmentId?: string; size: number; data?: string };
  parts?: GmailMessagePart[];
}

export interface GmailHeader {
  name: string;
  value: string;
}

export interface GmailHistoryItem {
  id: string;
  messages?: GmailMessage[];
  messagesAdded?: { message: GmailMessage }[];
  messagesDeleted?: { message: GmailMessage }[];
  labelsAdded?: { message: GmailMessage; labelIds: string[] }[];
  labelsRemoved?: { message: GmailMessage; labelIds: string[] }[];
}
