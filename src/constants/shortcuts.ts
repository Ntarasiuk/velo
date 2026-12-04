import {
  defineAppHotkeys,
  isHotkeySequence,
  normalizeHotkey,
  parseHotkey,
  validateHotkey,
  type AppHotkeyId,
  type CustomHotkeys,
  type Hotkey,
} from "@tanstack/react-hotkeys";

/**
 * Every in-app keyboard shortcut. Ids are the storage contract for the user's
 * custom bindings, so never rename one. `Mod` is Cmd on macOS, Ctrl elsewhere.
 * Declared `as const` first: tsc 5.9 can't infer an inline literal with `meta`.
 */
const SHORTCUT_DECLARATIONS = {
  "nav.next": { hotkey: "J", meta: { name: "Next thread", group: "Navigation" } },
  "nav.prev": { hotkey: "K", meta: { name: "Previous thread", group: "Navigation" } },
  "nav.open": { hotkey: "O", meta: { name: "Open thread", group: "Navigation" } },
  "nav.msgNext": { hotkey: "ArrowDown", meta: { name: "Next message in thread", group: "Navigation" } },
  "nav.msgPrev": { hotkey: "ArrowUp", meta: { name: "Previous message in thread", group: "Navigation" } },
  "nav.goInbox": { hotkey: ["G", "I"], meta: { name: "Go to Inbox", group: "Navigation" } },
  "nav.goStarred": { hotkey: ["G", "S"], meta: { name: "Go to Starred", group: "Navigation" } },
  "nav.goSent": { hotkey: ["G", "T"], meta: { name: "Go to Sent", group: "Navigation" } },
  "nav.goDrafts": { hotkey: ["G", "D"], meta: { name: "Go to Drafts", group: "Navigation" } },
  "nav.goPrimary": { hotkey: ["G", "P"], meta: { name: "Go to Primary", group: "Navigation" } },
  "nav.goUpdates": { hotkey: ["G", "U"], meta: { name: "Go to Updates", group: "Navigation" } },
  "nav.goPromotions": { hotkey: ["G", "O"], meta: { name: "Go to Promotions", group: "Navigation" } },
  "nav.goSocial": { hotkey: ["G", "C"], meta: { name: "Go to Social", group: "Navigation" } },
  "nav.goNewsletters": { hotkey: ["G", "N"], meta: { name: "Go to Newsletters", group: "Navigation" } },
  "nav.goTasks": { hotkey: ["G", "K"], meta: { name: "Go to Tasks", group: "Navigation" } },
  "nav.goAttachments": { hotkey: ["G", "A"], meta: { name: "Go to Attachments", group: "Navigation" } },
  "nav.escape": { hotkey: "Escape", meta: { name: "Close / Go back", group: "Navigation" } },

  "action.compose": { hotkey: "C", meta: { name: "Compose new email", group: "Actions" } },
  "action.reply": { hotkey: "R", meta: { name: "Reply", group: "Actions" } },
  "action.replyAll": { hotkey: "A", meta: { name: "Reply All", group: "Actions" } },
  "action.forward": { hotkey: "F", meta: { name: "Forward", group: "Actions" } },
  "action.archive": { hotkey: "E", meta: { name: "Archive", group: "Actions" } },
  "action.delete": { hotkey: "#", meta: { name: "Delete", group: "Actions" } },
  "action.spam": { hotkey: "!", meta: { name: "Report Spam / Not Spam", group: "Actions" } },
  "action.star": { hotkey: "S", meta: { name: "Star / Unstar", group: "Actions" } },
  "action.pin": { hotkey: "P", meta: { name: "Pin / Unpin", group: "Actions" } },
  "action.unsubscribe": { hotkey: "U", meta: { name: "Unsubscribe", group: "Actions" } },
  "action.mute": { hotkey: "M", meta: { name: "Mute / Unmute", group: "Actions" } },
  "action.createTaskFromEmail": { hotkey: "T", meta: { name: "Create task from email (AI)", group: "Actions" } },
  "action.moveToFolder": { hotkey: "V", meta: { name: "Move to folder/label", group: "Actions" } },
  "action.selectAll": { hotkey: "Mod+A", meta: { name: "Select all", group: "Actions" } },
  "action.selectFromHere": { hotkey: "Mod+Shift+A", meta: { name: "Select all from here", group: "Actions" } },

  "app.commandPalette": { hotkey: "/", meta: { name: "Command palette", group: "App" } },
  "app.toggleSidebar": { hotkey: "Mod+Shift+E", meta: { name: "Toggle sidebar", group: "App" } },
  "app.send": { hotkey: "Mod+Enter", meta: { name: "Send email", group: "App" } },
  "app.askInbox": { hotkey: "I", meta: { name: "Ask AI about your inbox", group: "App" } },
  "app.help": { hotkey: "?", meta: { name: "Show keyboard shortcuts", group: "App" } },
  "app.syncFolder": { hotkey: "Mod+R", meta: { name: "Check for new mail", group: "App" } },
} as const;

export const appHotkeys = defineAppHotkeys(SHORTCUT_DECLARATIONS);

declare module "@tanstack/react-hotkeys" {
  interface Register {
    appHotkeys: typeof appHotkeys;
  }
}

export type ShortcutId = AppHotkeyId;

export const SHORTCUT_GROUPS = ["Navigation", "Actions", "App"] as const;

export const SHORTCUT_IDS = Object.keys(appHotkeys) as ShortcutId[];

export const SHORTCUTS_BY_GROUP = SHORTCUT_GROUPS.map((group) => ({
  group,
  ids: SHORTCUT_IDS.filter((id) => appHotkeys[id].meta?.group === group),
}));

/** The binding in effect: the user's custom one (null = unbound), else the default. */
export function getEffectiveHotkey(id: ShortcutId, custom: CustomHotkeys | undefined): Hotkey | null {
  const value = custom?.[id];
  return value === undefined ? appHotkeys[id].defaultHotkey : value;
}

/**
 * Old bindings fired in text fields only for Ctrl/Cmd combos and F5; every other
 * key was left to the field. Keeps that rule for whatever key a shortcut is bound to.
 */
export function firesInInputs(hotkey: Hotkey): boolean {
  const first = isHotkeySequence(hotkey) ? hotkey[0] : hotkey;
  if (!first) return false;
  const parsed = parseHotkey(first);
  return parsed.ctrl || parsed.meta || parsed.key === "F5";
}

const boundChordsCache = new WeakMap<object, Set<string>>();
const DEFAULTS_KEY = {};

/** Normalized chords bound to any shortcut, for keys that only act while nothing else claims them. */
export function getBoundChords(custom: CustomHotkeys | undefined): Set<string> {
  const cacheKey = custom ?? DEFAULTS_KEY;
  let bound = boundChordsCache.get(cacheKey);
  if (!bound) {
    bound = new Set();
    for (const id of SHORTCUT_IDS) {
      const hotkey = getEffectiveHotkey(id, custom);
      if (hotkey && !isHotkeySequence(hotkey)) bound.add(normalizeHotkey(hotkey));
    }
    boundChordsCache.set(cacheKey, bound);
  }
  return bound;
}

const SHIFTED_SYMBOL = /^[^A-Za-z0-9]$/;

/**
 * Converts one binding saved by the old shortcut settings ("g then i", "Ctrl+K",
 * "j", "Shift+#") to a hotkey, or null when it can't be one.
 */
export function migrateLegacyBinding(keys: string): Hotkey | null {
  const steps = keys.split(" then ").map((step) => {
    const parts = step.trim().split("+").filter(Boolean);
    const key = parts.pop();
    if (!key) return null;
    const mods = new Set(parts.map((p) => (p === "Ctrl" || p === "Cmd" ? "Mod" : p)));
    // The old recorder wrote Shift with symbols it needs ("Shift+#"); the symbol alone means the same key.
    if (SHIFTED_SYMBOL.test(key)) mods.delete("Shift");
    const name = key.length === 1 ? key.toUpperCase() : key;
    return [...["Mod", "Alt", "Shift"].filter((m) => mods.has(m)), name].join("+");
  });
  if (steps.some((s) => s === null)) return null;
  const hotkey = (steps.length === 1 ? steps[0] : steps) as Hotkey;
  return validateHotkey(hotkey).valid ? hotkey : null;
}

/** Converts the old `custom_shortcuts` overrides to custom hotkeys, dropping anything unusable. */
export function migrateLegacyKeyMap(legacy: Record<string, unknown>): CustomHotkeys {
  const custom: CustomHotkeys = {};
  for (const [id, keys] of Object.entries(legacy)) {
    if (!(id in appHotkeys) || typeof keys !== "string") continue;
    const hotkey = migrateLegacyBinding(keys);
    if (hotkey) custom[id as ShortcutId] = hotkey;
  }
  return custom;
}
