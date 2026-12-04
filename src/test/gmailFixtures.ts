import { vi } from "vitest";
import type { GmailMessage, GmailMessagePart, GmailThread } from "@/services/gmail/client";
import type { BatchCall, BatchPart } from "@/services/gmail/batch";

const b64url = (text: string) =>
  btoa(unescape(encodeURIComponent(text))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export interface MessageOptions {
  from?: string;
  subject?: string;
  /** internalDate in ms. */
  date?: number;
  body?: string;
  snippet?: string;
  attachment?: boolean;
  listUnsubscribe?: string;
}

/** A Gmail API message as threads.get / messages.get (format=full) return it. */
export function gmailMessage(
  id: string,
  threadId: string,
  labelIds: string[],
  opts: MessageOptions = {},
): GmailMessage {
  const headers = [
    { name: "From", value: opts.from ?? "Sender <sender@example.com>" },
    { name: "To", value: "me@example.com" },
    { name: "Subject", value: opts.subject ?? `Subject ${threadId}` },
  ];
  if (opts.listUnsubscribe) headers.push({ name: "List-Unsubscribe", value: opts.listUnsubscribe });
  const textPart: GmailMessagePart = {
    partId: "0",
    mimeType: "text/plain",
    filename: "",
    headers: [],
    body: { size: 4, data: b64url(opts.body ?? `body of ${id}`) },
  };
  const parts: GmailMessagePart[] = [textPart];
  if (opts.attachment) {
    parts.push({
      partId: "1",
      mimeType: "application/pdf",
      filename: "file.pdf",
      headers: [],
      body: { size: 10, attachmentId: `att-${id}` },
    });
  }
  return {
    id,
    threadId,
    labelIds,
    snippet: opts.snippet ?? `snippet ${id}`,
    historyId: "1",
    internalDate: String(opts.date ?? 1_700_000_000_000),
    sizeEstimate: 100,
    payload: { partId: "", mimeType: "multipart/mixed", filename: "", headers, body: { size: 0 }, parts },
  };
}

export function gmailThread(id: string, messages: GmailMessage[], historyId = "100"): GmailThread {
  return { id, historyId, messages };
}

export const ok = <T>(body: T): BatchPart<T> => ({ status: 200, headers: {}, body, text: JSON.stringify(body) });
export const status = (code: number, text = ""): BatchPart => ({ status: code, headers: {}, body: undefined, text });

/** Answers batch calls by path; records every call. */
export function fakeBatch(answer: (call: BatchCall) => BatchPart) {
  const calls: BatchCall[] = [];
  const batch = vi.fn(async (list: BatchCall[]) => {
    calls.push(...list);
    return list.map(answer);
  });
  return { batch, calls };
}
