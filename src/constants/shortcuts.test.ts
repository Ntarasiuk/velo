import { describe, it, expect } from "vitest";
import { validateHotkey } from "@tanstack/react-hotkeys";
import {
  appHotkeys,
  firesInInputs,
  getBoundChords,
  getEffectiveHotkey,
  migrateLegacyBinding,
  migrateLegacyKeyMap,
  SHORTCUT_GROUPS,
  SHORTCUT_IDS,
  SHORTCUTS_BY_GROUP,
} from "./shortcuts";

describe("appHotkeys", () => {
  it("groups every shortcut under Navigation, Actions or App", () => {
    expect(SHORTCUT_GROUPS).toEqual(["Navigation", "Actions", "App"]);
    expect(SHORTCUTS_BY_GROUP.flatMap((g) => g.ids).sort()).toEqual([...SHORTCUT_IDS].sort());
  });

  it("names every shortcut and gives it a valid default", () => {
    for (const id of SHORTCUT_IDS) {
      const appHotkey = appHotkeys[id];
      expect(appHotkey.meta?.name?.trim()).toBeTruthy();
      expect(appHotkey.defaultHotkey).not.toBeNull();
      expect(validateHotkey(appHotkey.defaultHotkey!).valid).toBe(true);
    }
  });

  it("keeps the old default bindings", () => {
    expect(appHotkeys["nav.next"].defaultHotkey).toBe("J");
    expect(appHotkeys["nav.goInbox"].defaultHotkey).toEqual(["G", "I"]);
    expect(appHotkeys["action.delete"].defaultHotkey).toBe("#");
    expect(appHotkeys["app.syncFolder"].defaultHotkey).toBe("Mod+R");
    expect(appHotkeys["app.send"].defaultHotkey).toBe("Mod+Enter");
  });
});

describe("getEffectiveHotkey", () => {
  it("prefers the custom binding, including unbound", () => {
    expect(getEffectiveHotkey("nav.next", undefined)).toBe("J");
    expect(getEffectiveHotkey("nav.next", { "nav.next": "N" })).toBe("N");
    expect(getEffectiveHotkey("nav.next", { "nav.next": null })).toBeNull();
  });
});

describe("firesInInputs", () => {
  it("is true only for Cmd/Ctrl combos and F5", () => {
    expect(firesInInputs("Mod+R")).toBe(true);
    expect(firesInInputs("F5")).toBe(true);
    expect(firesInInputs("Escape")).toBe(false);
    expect(firesInInputs("E")).toBe(false);
    expect(firesInInputs(["G", "I"])).toBe(false);
  });
});

describe("getBoundChords", () => {
  it("lists bound chords, not sequences", () => {
    const bound = getBoundChords({ "action.archive": "Delete" });
    expect(bound.has("Delete")).toBe(true);
    expect(bound.has("E")).toBe(false);
    expect([...bound].some((c) => c.startsWith("G"))).toBe(false);
  });
});

describe("legacy migration", () => {
  it.each([
    ["g then i", ["G", "I"]],
    ["j", "J"],
    ["#", "#"],
    ["Shift+#", "#"],
    ["Ctrl+K", "Mod+K"],
    ["Cmd+Shift+E", "Mod+Shift+E"],
    ["Ctrl+Shift+A", "Mod+Shift+A"],
    ["Shift+J", "Shift+J"],
    ["Escape", "Escape"],
    ["F5", "F5"],
  ])("converts %s", (legacy, expected) => {
    expect(migrateLegacyBinding(legacy)).toEqual(expected);
  });

  it("drops unknown ids and unusable bindings", () => {
    expect(migrateLegacyKeyMap({ "nav.next": "n", "nope": "x", "nav.prev": " ", "nav.open": 3 })).toEqual({
      "nav.next": "N",
    });
  });
});
