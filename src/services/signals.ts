import { addBareInteraction, addInteractions, threadIdOfMessage, type Actor } from "@/services/db/interactions";

// Behaviour log for the triage model: what was done to which thread, and by whom.
// Everything stays in the local database.

const active: Record<Exclude<Actor, "user">, number> = { agent: 0, auto: 0 };

function currentActor(): Actor {
  if (active.agent > 0) return "agent";
  return active.auto > 0 ? "auto" : "user";
}

/**
 * Run `fn` as a rule or as the agent, so what it does is not counted as the user's choice.
 * Covers `fn` until its promise settles; a user action in that window is attributed to
 * the same actor, which errs on the side of not learning from it.
 */
export function runAs<T>(actor: Exclude<Actor, "user">, fn: () => T): T {
  active[actor]++;
  let settled = false;
  const done = () => {
    if (!settled) {
      settled = true;
      active[actor]--;
    }
  };
  try {
    const result = fn();
    if (result instanceof Promise) {
      void result.then(done, done);
      return result;
    }
    done();
    return result;
  } catch (err) {
    done();
    throw err;
  }
}

/**
 * Like runAs, but only for the synchronous part of `fn`. For actions that record their signal
 * before their first await (executeEmailAction does), so user actions while it is still in
 * flight are not misattributed.
 */
export function runAsSync<T>(actor: Exclude<Actor, "user">, fn: () => T): T {
  active[actor]++;
  try {
    return fn();
  } finally {
    active[actor]--;
  }
}

export type SignalValue = Record<string, string | number | boolean | null>;

/** Never throws and never blocks the action it describes. */
export function recordSignal(
  kind: string,
  accountId: string | null | undefined,
  threadIds: string | readonly string[] | null | undefined,
  value?: SignalValue,
): void {
  const actor = currentActor();
  const at = Date.now();
  const json = value ? JSON.stringify(value) : null;
  const ids = threadIds == null ? [] : typeof threadIds === "string" ? [threadIds] : [...new Set(threadIds)];
  const write = ids.length > 0 && accountId
    ? addInteractions(accountId, ids, kind, actor, json, at)
    : addBareInteraction(accountId ?? null, kind, actor, json, at);
  write.catch((err) => console.error("Failed to record signal:", err));
}

/** For places that know the message but not its thread, such as an attachment. */
export function recordMessageSignal(kind: string, accountId: string, messageId: string, value?: SignalValue): void {
  const actor = currentActor();
  const at = Date.now();
  threadIdOfMessage(accountId, messageId)
    .then((threadId) =>
      threadId
        ? addInteractions(accountId, [threadId], kind, actor, value ? JSON.stringify(value) : null, at)
        : undefined,
    )
    .catch((err) => console.error("Failed to record signal:", err));
}

type Action = { type: string; threadId?: string; read?: boolean; starred?: boolean; isSpam?: boolean; folderPath?: string; labelId?: string };

/** The signal a mail action stands for, or null for ones that say nothing (drafts). */
export function signalOfAction(action: Action): { kind: string; value?: SignalValue } | null {
  switch (action.type) {
    case "archive": return { kind: "archive" };
    case "trash": return { kind: "trash" };
    case "permanentDelete": return { kind: "delete_forever" };
    case "markRead": return { kind: action.read ? "mark_read" : "mark_unread" };
    case "star": return { kind: action.starred ? "star" : "unstar" };
    case "spam": return { kind: action.isSpam ? "spam" : "not_spam" };
    case "moveToFolder": return { kind: "move", value: { folder: action.folderPath ?? null } };
    case "addLabel": return { kind: "label_add", value: { label: action.labelId ?? null } };
    case "removeLabel": return { kind: "label_remove", value: { label: action.labelId ?? null } };
    case "sendMessage": return { kind: action.threadId ? "reply" : "send_new" };
    default: return null;
  }
}
