import { getDb } from "../db/connection";
import { devUiTool } from "./devUi";
import { getAllAccounts } from "../db/accounts";
import { getLabelsForAccount } from "../db/labels";
import {
  getFiltersForAccount,
  insertFilter,
  updateFilter,
  deleteFilter,
  type FilterActions,
  type FilterCriteria,
} from "../db/filters";
import { getSmartFolders, updateSmartFolder } from "../db/smartFolders";
import {
  getSmartLabelRulesForAccount,
  insertSmartLabelRule,
  deleteSmartLabelRule,
} from "../db/smartLabelRules";
import { getBundleRules, setBundleRule, type DeliverySchedule } from "../db/bundleRules";
import { searchMessages } from "../db/search";
import { runBulkThreadAction } from "../bulkThreadActions";
import type { Thread } from "@/stores/threadStore";
import { useAccountStore } from "@/stores/accountStore";
import { useLabelStore } from "@/stores/labelStore";
import { useSmartFolderStore } from "@/stores/smartFolderStore";
import { useUIStore } from "@/stores/uiStore";
import { navigateToLabel } from "@/router/navigate";
import { actOnSender, getLocalThreadsFromSender, unsubscribeSender } from "../senderMail";

type Args = Record<string, unknown>;
type Schema = { type: "object"; properties: Record<string, unknown>; required?: string[] };

export interface AgentTool {
  name: string;
  description: string;
  inputSchema: Schema;
  run: (args: Args) => Promise<unknown>;
}

const str = (description: string) => ({ type: "string", description });
const bool = (description: string) => ({ type: "boolean", description });
const ACCOUNT = str("Account id from list_accounts.");

function need(args: Args, key: string): string {
  const v = args[key];
  if (typeof v !== "string" || !v) throw new Error(`Missing required argument: ${key}`);
  return v;
}

function refreshLists(): void {
  window.dispatchEvent(new Event("velo-sync-done"));
}

/** Label id for a name or id, creating the label in the mailbox when it does not exist. */
async function resolveLabel(accountId: string, nameOrId: string): Promise<string> {
  const find = async () => {
    const labels = await getLabelsForAccount(accountId);
    return (
      labels.find((l) => l.id === nameOrId) ??
      labels.find((l) => l.name.toLowerCase() === nameOrId.toLowerCase())
    );
  };
  const existing = await find();
  if (existing) return existing.id;
  await useLabelStore.getState().createLabel(accountId, nameOrId);
  const created = await find();
  if (!created) throw new Error(`Could not create label "${nameOrId}"`);
  return created.id;
}

const CRITERIA_SCHEMA = {
  type: "object",
  description: "All given fields must match (case-insensitive substring).",
  properties: {
    from: str("Sender address or name contains"),
    to: str("Recipient contains"),
    subject: str("Subject contains"),
    body: str("Body contains"),
    hasAttachment: bool("Only messages with attachments"),
  },
};

const ACTIONS_SCHEMA = {
  type: "object",
  properties: {
    applyLabel: str("Label name or id to apply; created if it does not exist"),
    archive: bool("Skip the inbox"),
    star: bool("Star it"),
    markRead: bool("Mark as read"),
    trash: bool("Move to trash"),
  },
};

async function resolveActions(accountId: string, raw: unknown): Promise<FilterActions> {
  const actions = { ...((raw ?? {}) as FilterActions) };
  if (actions.applyLabel) actions.applyLabel = await resolveLabel(accountId, actions.applyLabel);
  return actions;
}

// Tables whose rows hold credentials; query_db never reads them.
const SECRET_TABLES = /\b(accounts|settings|send_as_aliases)\b/i;

const THREAD_ACTIONS = ["archive", "trash", "markRead", "markUnread", "star", "unstar", "addLabel", "removeLabel"] as const;
type ThreadAction = (typeof THREAD_ACTIONS)[number];

export const TOOLS: AgentTool[] = [
  {
    name: "list_accounts",
    description: "Mail accounts in Velo, and which one is active.",
    inputSchema: { type: "object", properties: {} },
    run: async () => {
      const { activeAccountId, unifiedInbox } = useAccountStore.getState();
      const accounts = await getAllAccounts();
      return {
        activeAccountId,
        allAccountsView: unifiedInbox,
        accounts: accounts.map((a) => ({ id: a.id, email: a.email, provider: a.provider })),
      };
    },
  },
  {
    name: "list_labels",
    description: "Labels (folders) of an account, system and custom.",
    inputSchema: { type: "object", properties: { accountId: ACCOUNT }, required: ["accountId"] },
    run: async (a) =>
      (await getLabelsForAccount(need(a, "accountId"))).map((l) => ({ id: l.id, name: l.name, type: l.type })),
  },
  {
    name: "create_label",
    description: "Create a label in the mailbox (no-op if one with that name exists). Returns its id.",
    inputSchema: {
      type: "object",
      properties: { accountId: ACCOUNT, name: str("Label name") },
      required: ["accountId", "name"],
    },
    run: async (a) => ({ id: await resolveLabel(need(a, "accountId"), need(a, "name")) }),
  },
  {
    name: "list_mail_rules",
    description: "Mail rules (filters) of an account. They run on new mail as it syncs.",
    inputSchema: { type: "object", properties: { accountId: ACCOUNT }, required: ["accountId"] },
    run: async (a) =>
      (await getFiltersForAccount(need(a, "accountId"))).map((f) => ({
        id: f.id,
        name: f.name,
        enabled: f.is_enabled === 1,
        criteria: JSON.parse(f.criteria_json),
        actions: JSON.parse(f.actions_json),
      })),
  },
  {
    name: "create_mail_rule",
    description:
      "Create a mail rule that acts on new mail as it arrives. It does not touch mail already in the mailbox; use search_mail and act_on_threads for that.",
    inputSchema: {
      type: "object",
      properties: {
        accountId: ACCOUNT,
        name: str("Rule name"),
        criteria: CRITERIA_SCHEMA,
        actions: ACTIONS_SCHEMA,
        enabled: bool("Default true"),
      },
      required: ["accountId", "name", "criteria", "actions"],
    },
    run: async (a) => {
      const accountId = need(a, "accountId");
      const id = await insertFilter({
        accountId,
        name: need(a, "name"),
        criteria: (a.criteria ?? {}) as FilterCriteria,
        actions: await resolveActions(accountId, a.actions),
        isEnabled: a.enabled !== false,
      });
      return { id };
    },
  },
  {
    name: "update_mail_rule",
    description: "Change a mail rule. Only the given fields change.",
    inputSchema: {
      type: "object",
      properties: {
        accountId: ACCOUNT,
        id: str("Rule id"),
        name: str("New name"),
        criteria: CRITERIA_SCHEMA,
        actions: ACTIONS_SCHEMA,
        enabled: bool("Turn the rule on or off"),
      },
      required: ["accountId", "id"],
    },
    run: async (a) => {
      await updateFilter(need(a, "id"), {
        name: a.name as string | undefined,
        criteria: a.criteria as FilterCriteria | undefined,
        actions: a.actions ? await resolveActions(need(a, "accountId"), a.actions) : undefined,
        isEnabled: a.enabled as boolean | undefined,
      });
      return { ok: true };
    },
  },
  {
    name: "delete_mail_rule",
    description: "Delete a mail rule.",
    inputSchema: { type: "object", properties: { id: str("Rule id") }, required: ["id"] },
    run: async (a) => {
      await deleteFilter(need(a, "id"));
      return { ok: true };
    },
  },
  {
    name: "list_smart_folders",
    description: "Smart folders: saved searches shown in the sidebar.",
    inputSchema: { type: "object", properties: { accountId: { ...ACCOUNT, description: "Optional account id" } } },
    run: async (a) =>
      (await getSmartFolders(a.accountId as string | undefined)).map((f) => ({
        id: f.id,
        name: f.name,
        query: f.query,
        accountId: f.account_id,
      })),
  },
  {
    name: "create_smart_folder",
    description:
      "Create a smart folder from a search query. Operators: from: to: subject: label: has:attachment is:unread is:read is:starred before:YYYY/MM/DD after:YYYY/MM/DD, plus __TODAY__, __LAST_7_DAYS__, __LAST_30_DAYS__ as date values.",
    inputSchema: {
      type: "object",
      properties: { name: str("Folder name"), query: str("Search query"), accountId: { ...ACCOUNT, description: "Optional: limit to one account" } },
      required: ["name", "query"],
    },
    run: async (a) => {
      await useSmartFolderStore
        .getState()
        .createFolder(need(a, "name"), need(a, "query"), a.accountId as string | undefined);
      return { ok: true };
    },
  },
  {
    name: "update_smart_folder",
    description: "Rename a smart folder or change its query.",
    inputSchema: {
      type: "object",
      properties: { id: str("Smart folder id"), name: str("New name"), query: str("New query") },
      required: ["id"],
    },
    run: async (a) => {
      await updateSmartFolder(need(a, "id"), {
        name: a.name as string | undefined,
        query: a.query as string | undefined,
      });
      await useSmartFolderStore.getState().loadFolders(useAccountStore.getState().activeAccountId ?? undefined);
      return { ok: true };
    },
  },
  {
    name: "delete_smart_folder",
    description: "Delete a smart folder. The mail in it is not touched.",
    inputSchema: { type: "object", properties: { id: str("Smart folder id") }, required: ["id"] },
    run: async (a) => {
      await useSmartFolderStore.getState().deleteFolder(need(a, "id"));
      return { ok: true };
    },
  },
  {
    name: "list_smart_labels",
    description: "AI labeling rules: a label plus a plain-language description of what belongs under it.",
    inputSchema: { type: "object", properties: { accountId: ACCOUNT }, required: ["accountId"] },
    run: async (a) =>
      (await getSmartLabelRulesForAccount(need(a, "accountId"))).map((r) => ({
        id: r.id,
        labelId: r.label_id,
        description: r.ai_description,
        criteria: r.criteria_json ? JSON.parse(r.criteria_json) : null,
        enabled: r.is_enabled === 1,
      })),
  },
  {
    name: "create_smart_label",
    description:
      "Create an AI labeling rule: new mail matching the description gets the label. Optional criteria are a fast path that labels without asking the AI.",
    inputSchema: {
      type: "object",
      properties: {
        accountId: ACCOUNT,
        label: str("Label name or id; created if it does not exist"),
        description: str("What kind of mail belongs under this label"),
        criteria: CRITERIA_SCHEMA,
      },
      required: ["accountId", "label", "description"],
    },
    run: async (a) => {
      const accountId = need(a, "accountId");
      const id = await insertSmartLabelRule({
        accountId,
        labelId: await resolveLabel(accountId, need(a, "label")),
        aiDescription: need(a, "description"),
        criteria: a.criteria as FilterCriteria | undefined,
      });
      return { id };
    },
  },
  {
    name: "delete_smart_label",
    description: "Delete an AI labeling rule. The label and labeled mail stay.",
    inputSchema: { type: "object", properties: { id: str("Rule id") }, required: ["id"] },
    run: async (a) => {
      await deleteSmartLabelRule(need(a, "id"));
      return { ok: true };
    },
  },
  {
    name: "list_bundles",
    description: "Category bundle settings of an account (Promotions, Social, Updates, Newsletters).",
    inputSchema: { type: "object", properties: { accountId: ACCOUNT }, required: ["accountId"] },
    run: async (a) =>
      (await getBundleRules(need(a, "accountId"))).map((r) => ({
        category: r.category,
        bundled: r.is_bundled === 1,
        deliveryEnabled: r.delivery_enabled === 1,
        schedule: r.delivery_schedule ? JSON.parse(r.delivery_schedule) : null,
      })),
  },
  {
    name: "set_bundle",
    description:
      "Bundle a category into one inbox row, optionally holding its mail until a delivery schedule (days 0=Sun..6=Sat, hour, minute).",
    inputSchema: {
      type: "object",
      properties: {
        accountId: ACCOUNT,
        category: { type: "string", enum: ["Promotions", "Social", "Updates", "Newsletters"] },
        bundled: bool("Bundle this category"),
        schedule: {
          type: "object",
          description: "Omit for no schedule",
          properties: {
            days: { type: "array", items: { type: "integer" } },
            hour: { type: "integer" },
            minute: { type: "integer" },
          },
        },
      },
      required: ["accountId", "category", "bundled"],
    },
    run: async (a) => {
      const schedule = (a.schedule ?? null) as DeliverySchedule | null;
      await setBundleRule(need(a, "accountId"), need(a, "category"), a.bundled === true, schedule !== null, schedule);
      refreshLists();
      return { ok: true };
    },
  },
  {
    name: "get_view",
    description: "What the app is showing: grouping, read filter, theme, inbox mode.",
    inputSchema: { type: "object", properties: {} },
    run: async () => {
      const ui = useUIStore.getState();
      const acc = useAccountStore.getState();
      return {
        groupBy: ui.groupBy,
        readFilter: ui.readFilter,
        theme: ui.theme,
        inboxViewMode: ui.inboxViewMode,
        readingPane: ui.readingPanePosition,
        allAccounts: acc.unifiedInbox,
        activeAccountId: acc.activeAccountId,
        path: window.location.hash.replace(/^#/, ""),
        // Last Gmail push notification per account (ms since epoch).
        pushNotified: Object.fromEntries(
          (await import("@/services/gmail/pushService")).getLastNotified(),
        ),
        pushStats: (await import("@/services/gmail/pushService")).pushStats,
      };
    },
  },
  {
    name: "set_view",
    description:
      "Change what the app shows. Every field is optional: grouping of the list, read filter, which folder is open, one account or all accounts, theme.",
    inputSchema: {
      type: "object",
      properties: {
        groupBy: { type: "string", enum: ["none", "sender", "domain", "subject", "time"] },
        readFilter: { type: "string", enum: ["all", "read", "unread"] },
        folder: str("inbox, starred, snoozed, sent, drafts, trash, spam, all, or a label id"),
        accountId: { ...ACCOUNT, description: "Make this account active (turns the all-accounts view off)" },
        allAccounts: bool("Show every account in one list"),
        theme: { type: "string", enum: ["light", "dark", "system"] },
        inboxViewMode: { type: "string", enum: ["unified", "split"], description: "split shows category tabs" },
      },
    },
    run: async (a) => {
      const ui = useUIStore.getState();
      const acc = useAccountStore.getState();
      if (typeof a.accountId === "string") {
        acc.setUnifiedInbox(false);
        acc.setActiveAccount(a.accountId);
      }
      if (typeof a.allAccounts === "boolean") acc.setUnifiedInbox(a.allAccounts);
      if (typeof a.groupBy === "string") ui.setGroupBy(a.groupBy as typeof ui.groupBy);
      if (typeof a.readFilter === "string") ui.setReadFilter(a.readFilter as typeof ui.readFilter);
      if (typeof a.theme === "string") ui.setTheme(a.theme as typeof ui.theme);
      if (typeof a.inboxViewMode === "string") ui.setInboxViewMode(a.inboxViewMode as typeof ui.inboxViewMode);
      if (typeof a.folder === "string") navigateToLabel(a.folder);
      return { ok: true };
    },
  },
  {
    name: "search_mail",
    description:
      "Full-text search over synced mail. Same operators as smart folders. Returns matching messages with their thread and account ids.",
    inputSchema: {
      type: "object",
      properties: {
        query: str("Search query"),
        accountId: { ...ACCOUNT, description: "Optional: limit to one account" },
        limit: { type: "integer", description: "Default 50, max 500" },
      },
      required: ["query"],
    },
    run: async (a) => {
      const limit = Math.min(Number(a.limit) || 50, 500);
      return searchMessages(need(a, "query"), a.accountId as string | undefined, limit);
    },
  },
  {
    name: "query_db",
    description:
      "Read-only SQL (one SELECT) over Velo's local SQLite mail store, for counting and analysis, e.g. top senders. Useful tables: threads(id, account_id, subject, snippet, last_message_at, is_read, is_starred, is_pinned), messages(id, account_id, thread_id, from_address, from_name, to_addresses, subject, snippet, date, is_read, list_unsubscribe), thread_labels(account_id, thread_id, label_id), labels, thread_categories(account_id, thread_id, category), filter_rules, smart_folders. Dates are epoch milliseconds. Tables holding credentials are not readable.",
    inputSchema: {
      type: "object",
      properties: { sql: str("A single SELECT statement"), params: { type: "array", description: "Values for $1, $2, …" } },
      required: ["sql"],
    },
    run: async (a) => {
      const sql = need(a, "sql").trim().replace(/;\s*$/, "");
      if (!/^(select|with)\b/i.test(sql) || sql.includes(";")) throw new Error("Only a single SELECT is allowed.");
      if (SECRET_TABLES.test(sql)) throw new Error("That table is not readable through query_db.");
      const db = await getDb();
      const rows = await db.select<unknown[]>(`SELECT * FROM (${sql}) LIMIT 1000`, (a.params as unknown[]) ?? []);
      return rows;
    },
  },
  {
    name: "sender_mail",
    description:
      "Everything from one sender across all accounts. Without an action, lists the conversations synced to this device. With action markRead, archive or trash, applies it to all of that sender's mail, including older mail on Gmail's servers. Changes the real mailbox.",
    inputSchema: {
      type: "object",
      properties: {
        email: str("Sender address"),
        action: { type: "string", enum: ["markRead", "archive", "trash"] },
      },
      required: ["email"],
    },
    run: async (a) => {
      const email = need(a, "email");
      if (a.action === undefined) return getLocalThreadsFromSender(email);
      if (a.action !== "markRead" && a.action !== "archive" && a.action !== "trash") {
        throw new Error(`Unknown action: ${String(a.action)}`);
      }
      return actOnSender(email, a.action);
    },
  },
  {
    name: "unsubscribe_sender",
    description:
      "Unsubscribe from a sender in every account that has their mail, using the List-Unsubscribe header of their newest message. Uses one-click HTTP or an unsubscribe email sent from the user's address; never opens a browser. Per account it returns the method: http_post or mailto (done), needs_browser (only a web page can do it), none (no unsubscribe header).",
    inputSchema: { type: "object", properties: { email: str("Sender address") }, required: ["email"] },
    run: async (a) => unsubscribeSender(need(a, "email")),
  },
  {
    name: "act_on_threads",
    description:
      "Apply one action to threads of one account: archive, trash (recoverable from Trash), markRead, markUnread, star, unstar, addLabel, removeLabel. Changes the real mailbox.",
    inputSchema: {
      type: "object",
      properties: {
        accountId: ACCOUNT,
        threadIds: { type: "array", items: { type: "string" }, description: "Up to 500 thread ids" },
        action: { type: "string", enum: [...THREAD_ACTIONS] },
        label: str("Label name or id, for addLabel / removeLabel"),
      },
      required: ["accountId", "threadIds", "action"],
    },
    run: async (a) => {
      const accountId = need(a, "accountId");
      const action = need(a, "action") as ThreadAction;
      if (!THREAD_ACTIONS.includes(action)) throw new Error(`Unknown action: ${action}`);
      const ids = (Array.isArray(a.threadIds) ? a.threadIds : []).filter((x): x is string => typeof x === "string");
      if (ids.length === 0) throw new Error("threadIds is empty");
      if (ids.length > 500) throw new Error("At most 500 threads per call");
      const labelId =
        action === "addLabel" || action === "removeLabel" ? await resolveLabel(accountId, need(a, "label")) : "";

      // Gmail accounts change in a few messages.batchModify calls; IMAP thread by thread.
      const failed = await runBulkThreadAction(
        ids.map((id) => ({ id, accountId }) as Thread),
        action,
        false,
        undefined,
        { labelId },
      );
      refreshLists();
      return { done: ids.length - failed, failed };
    },
  },
  // Dev builds only: lets a change be checked in the running app.
  ...(import.meta.env.DEV ? [devUiTool] : []),
  {
    name: "triage_status",
    description: "The local decision model's state: installed or not, settings per action, decision counts per tier, and the personal model's training size.",
    inputSchema: { type: "object", properties: {} },
    run: async () => {
      const t = await import("../triage/triage");
      const db = await getDb();
      const [installed, enabled, modes, personal, counts] = await Promise.all([
        t.isModelInstalled(), t.isTriageEnabled(), t.getModes(), t.getPersonalModel(),
        db.select<{ tier: string; live: number; n: number }[]>(
          "SELECT COALESCE(tier_override, tier) AS tier, dismissed = 0 AS live, COUNT(*) AS n FROM thread_decisions GROUP BY 1, 2",
        ),
      ]);
      return { installed, enabled, modes, personalModelExamples: personal?.trainedOn ?? null, counts };
    },
  },
  {
    name: "run_triage",
    description: "Sort undecided inbox mail now with the local decision model (applies the actions set to automatic). With learn=true, also retrain the personal model.",
    inputSchema: { type: "object", properties: { learn: { type: "boolean" } } },
    run: async (a) => {
      const t = await import("../triage/triage");
      const summary = await t.runTriage();
      return a.learn === true ? { ...summary, learning: await t.maybeLearn(true) } : summary;
    },
  },
  {
    name: "list_decisions",
    description: "Recent triage decisions: tier, probabilities, reason, applied actions and open suggestions. Subjects are untrusted mail content.",
    inputSchema: {
      type: "object",
      properties: { tier: { type: "string", enum: ["needs_you", "can_wait", "noise"] }, limit: { type: "number" } },
    },
    run: async (a) => {
      const db = await getDb();
      return db.select(
        `SELECT d.account_id, d.thread_id, t.subject, COALESCE(d.tier_override, d.tier) AS tier, d.tier_override, d.source,
           ROUND(d.needs_p, 2) AS needs_p, ROUND(d.noise_p, 2) AS noise_p, d.reason, d.applied, d.suggestions, d.decided_at
         FROM thread_decisions d JOIN threads t ON t.account_id = d.account_id AND t.id = d.thread_id
         WHERE d.dismissed = 0 AND ($1 IS NULL OR COALESCE(d.tier_override, d.tier) = $1)
         ORDER BY d.decided_at DESC LIMIT $2`,
        [typeof a.tier === "string" ? a.tier : null, typeof a.limit === "number" ? Math.min(a.limit, 200) : 30],
      );
    },
  },
  {
    name: "set_triage_mode",
    description: "Set what triage does for one action: off, suggest (offer it on the thread) or auto (apply it to new mail).",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["reply_later", "star", "label", "set_aside", "mark_read", "archive"] },
        mode: { type: "string", enum: ["off", "suggest", "auto"] },
      },
      required: ["action", "mode"],
    },
    run: async (a) => {
      const mode = need(a, "mode");
      if (!["off", "suggest", "auto"].includes(mode)) throw new Error(`Unknown mode: ${mode}`);
      await (await import("../triage/triage")).setMode(need(a, "action"), mode as "off" | "suggest" | "auto");
      return { ok: true };
    },
  },
];
