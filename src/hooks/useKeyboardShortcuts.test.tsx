import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { StrictMode, type ReactNode } from "react";

const h = vi.hoisted(() => ({
  ui: {
    inboxViewMode: "unified",
    readingPanePosition: "right",
    defaultReplyMode: "reply",
    toggleSidebar: vi.fn(),
    setSyncingFolder: vi.fn(),
  },
  threads: {
    threads: [{ id: "t1" }, { id: "t2" }] as { id: string }[],
    selectedThreadIds: new Set<string>(),
    clearMultiSelect: vi.fn(),
    selectAll: vi.fn(),
    selectAllFromHere: vi.fn(),
    removeThread: vi.fn(),
    updateThread: vi.fn(),
  },
  composer: { isOpen: false, openComposer: vi.fn(), closeComposer: vi.fn() },
  contextMenu: { menuType: null as string | null, closeMenu: vi.fn() },
  selectedThreadId: null as string | null,
  settings: {} as Record<string, string>,
  setSetting: vi.fn(async () => {}),
}));

vi.mock("@/stores/uiStore", () => ({ useUIStore: { getState: () => h.ui } }));
vi.mock("@/stores/threadStore", () => ({
  useThreadStore: { getState: () => h.threads },
  threadAccountId: (_id: string, fallback: string) => fallback,
}));
vi.mock("@/stores/composerStore", () => ({ useComposerStore: { getState: () => h.composer } }));
vi.mock("@/stores/accountStore", () => ({ useAccountStore: { getState: () => ({ activeAccountId: "a1" }) } }));
vi.mock("@/stores/contextMenuStore", () => ({ useContextMenuStore: { getState: () => h.contextMenu } }));
vi.mock("@/services/db/settings", () => ({
  getSetting: vi.fn(async (key: string) => h.settings[key] ?? null),
  setSetting: (...args: unknown[]) => h.setSetting(...(args as [])),
}));
vi.mock("@/router/navigate", () => ({
  navigateToLabel: vi.fn(),
  navigateToThread: vi.fn(),
  navigateBack: vi.fn(),
  getActiveLabel: () => "inbox",
  getSelectedThreadId: () => h.selectedThreadId,
}));
vi.mock("@/services/emailActions", () => ({
  archiveThread: vi.fn(async () => {}),
  trashThread: vi.fn(async () => {}),
  permanentDeleteThread: vi.fn(),
  starThread: vi.fn(),
  spamThread: vi.fn(),
}));
vi.mock("@/services/db/threads", () => ({
  deleteThread: vi.fn(),
  pinThread: vi.fn(),
  unpinThread: vi.fn(),
  muteThread: vi.fn(),
  unmuteThread: vi.fn(),
}));
const deleteThreads = vi.fn(async () => {});
vi.mock("@/services/threads/deleteThreads", () => ({ deleteThreads: (...args: unknown[]) => deleteThreads(...(args as [])) }));
vi.mock("@/services/gmail/draftDeletion", () => ({ deleteDraftsForThread: vi.fn() }));
vi.mock("@/services/gmail/tokenManager", () => ({ getGmailClient: vi.fn() }));
vi.mock("@/services/db/messages", () => ({ getMessagesForThread: vi.fn() }));
vi.mock("@/components/email/MessageItem", () => ({ parseUnsubscribeUrl: vi.fn() }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("@/services/gmail/syncManager", () => ({ refreshMail: vi.fn(async () => {}) }));

import { act, fireEvent, render, renderHook } from "@testing-library/react";
import { HotkeyManager, useCustomHotkeys } from "@tanstack/react-hotkeys";
import { KeyboardShortcuts } from "./useKeyboardShortcuts";
import { ShortcutsProvider } from "@/components/shortcuts/ShortcutsProvider";
import { useShortcutStore } from "@/stores/shortcutStore";
import { navigateBack, navigateToLabel, navigateToThread } from "@/router/navigate";
import { archiveThread, trashThread } from "@/services/emailActions";
import { refreshMail } from "@/services/gmail/syncManager";

const MAC = { platform: "mac" } as const;

function Wrapper({ children }: { children: ReactNode }) {
  return <ShortcutsProvider defaultOptions={MAC}>{children}</ShortcutsProvider>;
}

async function mount({ strict = false } = {}) {
  const tree = (
    <Wrapper>
      <KeyboardShortcuts />
    </Wrapper>
  );
  const result = render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  // Let the provider load saved bindings.
  await act(async () => {});
  return result;
}

const CODES: Record<string, string> = { "/": "Slash", "?": "Slash", "#": "Digit3", Escape: "Escape", F5: "F5" };

/** Presses a key where focus is, as a browser would. */
function press(key: string, init: KeyboardEventInit = {}, target: Element = document.activeElement ?? document.body) {
  const code = CODES[key] ?? (key.length === 1 ? `Key${key.toUpperCase()}` : key);
  fireEvent.keyDown(target, { key, code, ...init });
  fireEvent.keyUp(target, { key, code, ...init });
}

function listen(name: string) {
  const listener = vi.fn();
  window.addEventListener(name, listener);
  return listener;
}

describe("useKeyboardShortcuts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.ui.readingPanePosition = "right";
    h.composer.isOpen = false;
    h.contextMenu.menuType = null;
    h.selectedThreadId = null;
    h.threads.selectedThreadIds = new Set();
    h.settings = {};
    useShortcutStore.setState({ customHotkeys: undefined });
  });

  afterEach(() => {
    HotkeyManager.resetInstance();
    document.body.innerHTML = "";
  });

  describe("default bindings", () => {
    it("dispatches velo-toggle-ask-inbox on i", async () => {
      await mount();
      const listener = listen("velo-toggle-ask-inbox");
      press("i");
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("dispatches velo-toggle-command-palette on / and on Cmd+K", async () => {
      await mount();
      const listener = listen("velo-toggle-command-palette");
      press("/");
      press("k", { metaKey: true });
      expect(listener).toHaveBeenCalledTimes(2);
    });

    it("dispatches velo-toggle-shortcuts-help on ?", async () => {
      await mount();
      const listener = listen("velo-toggle-shortcuts-help");
      press("?", { shiftKey: true });
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("runs Cmd combos and refreshes on Cmd+R and F5", async () => {
      await mount();
      press("E", { metaKey: true, shiftKey: true });
      expect(h.ui.toggleSidebar).toHaveBeenCalledTimes(1);
      press("a", { metaKey: true });
      expect(h.threads.selectAll).toHaveBeenCalledTimes(1);
      press("r", { metaKey: true });
      press("F5");
      expect(refreshMail).toHaveBeenCalledTimes(2);
    });

    it("moves through the list with arrows unless a full-screen thread is open", async () => {
      await mount();
      press("ArrowDown");
      expect(navigateToThread).toHaveBeenCalledWith("t1");

      h.ui.readingPanePosition = "hidden";
      h.selectedThreadId = "t1";
      vi.mocked(navigateToThread).mockClear();
      press("ArrowDown");
      expect(navigateToThread).not.toHaveBeenCalled();
    });

    it("deletes on # and on Delete/Backspace", async () => {
      h.selectedThreadId = "t1";
      await mount();
      press("#", { shiftKey: true });
      press("Delete");
      press("Backspace");
      await act(async () => {});
      expect(deleteThreads).toHaveBeenCalledTimes(3);
      expect(deleteThreads).toHaveBeenCalledWith([{ id: "t1", accountId: "a1" }], expect.anything());
    });
  });

  describe("Escape", () => {
    it("goes back when a thread is open", async () => {
      h.selectedThreadId = "t1";
      await mount();
      press("Escape");
      expect(navigateBack).toHaveBeenCalledTimes(1);
    });

    it("closes an open context menu first, even from a text field", async () => {
      h.selectedThreadId = "t1";
      h.contextMenu.menuType = "thread";
      await mount();
      const input = document.body.appendChild(document.createElement("input"));
      input.focus();
      press("Escape");
      expect(h.contextMenu.closeMenu).toHaveBeenCalledTimes(1);
      expect(navigateBack).not.toHaveBeenCalled();
    });

    it("closes the composer before clearing selection or going back", async () => {
      h.selectedThreadId = "t1";
      h.composer.isOpen = true;
      await mount();
      press("Escape");
      expect(h.composer.closeComposer).toHaveBeenCalledTimes(1);
      expect(navigateBack).not.toHaveBeenCalled();
    });
  });

  describe("sequences", () => {
    it("runs g then i, without also running i", async () => {
      await mount();
      const askInbox = listen("velo-toggle-ask-inbox");
      press("g");
      press("i");
      expect(navigateToLabel).toHaveBeenCalledWith("inbox");
      expect(askInbox).not.toHaveBeenCalled();
    });

    it("lets a key that doesn't continue the sequence act on its own", async () => {
      await mount();
      press("g");
      press("j");
      expect(navigateToLabel).not.toHaveBeenCalled();
      expect(navigateToThread).toHaveBeenCalledWith("t1");
    });

    it("times out after a second", async () => {
      vi.useFakeTimers();
      try {
        await mount();
        const askInbox = listen("velo-toggle-ask-inbox");
        press("g");
        await act(async () => {
          vi.advanceTimersByTime(1100);
        });
        press("i");
        expect(navigateToLabel).not.toHaveBeenCalled();
        expect(askInbox).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("typing in text fields", () => {
    it.each([
      ["input", () => document.createElement("input")],
      ["textarea", () => document.createElement("textarea")],
      [
        "contenteditable",
        () => {
          const div = Object.assign(document.createElement("div"), { contentEditable: "true", tabIndex: 0 });
          // jsdom doesn't compute isContentEditable.
          Object.defineProperty(div, "isContentEditable", { value: true });
          return div;
        },
      ],
    ])("ignores single keys, sequences, Escape and Delete in a %s", async (_name, create) => {
      h.selectedThreadId = "t1";
      await mount();
      const field = document.body.appendChild(create());
      field.focus();
      const askInbox = listen("velo-toggle-ask-inbox");
      press("i");
      press("c");
      press("e");
      press("g");
      press("i");
      press("Escape");
      press("Backspace");
      await act(async () => {});
      expect(askInbox).not.toHaveBeenCalled();
      expect(h.composer.openComposer).not.toHaveBeenCalled();
      expect(archiveThread).not.toHaveBeenCalled();
      expect(navigateToLabel).not.toHaveBeenCalled();
      expect(navigateBack).not.toHaveBeenCalled();
      expect(trashThread).not.toHaveBeenCalled();
    });

    it("still runs Cmd combos and F5", async () => {
      await mount();
      const input = document.body.appendChild(document.createElement("input"));
      input.focus();
      press("E", { metaKey: true, shiftKey: true });
      press("F5");
      press("r", { metaKey: true });
      expect(h.ui.toggleSidebar).toHaveBeenCalledTimes(1);
      expect(refreshMail).toHaveBeenCalledTimes(2);
    });
  });

  describe("rebinding", () => {
    it("uses saved bindings", async () => {
      h.settings.custom_hotkeys = JSON.stringify({ "app.askInbox": "Q", "nav.goInbox": ["G", "X"] });
      await mount();
      const askInbox = listen("velo-toggle-ask-inbox");
      press("i");
      expect(askInbox).not.toHaveBeenCalled();
      press("q");
      expect(askInbox).toHaveBeenCalledTimes(1);
      press("g");
      press("x");
      expect(navigateToLabel).toHaveBeenCalledWith("inbox");
    });

    it("migrates bindings saved before TanStack Hotkeys", async () => {
      h.settings.custom_shortcuts = JSON.stringify({ "app.askInbox": "Ctrl+J", "nav.goInbox": "g then x" });
      await mount();
      const askInbox = listen("velo-toggle-ask-inbox");
      press("j", { metaKey: true });
      expect(askInbox).toHaveBeenCalledTimes(1);
      press("g");
      press("x");
      expect(navigateToLabel).toHaveBeenCalledWith("inbox");
    });

    it("applies and saves a binding changed in settings", async () => {
      await mount();
      const { result } = renderHook(() => useCustomHotkeys(), { wrapper: Wrapper });
      await act(async () => {});
      let conflicts: unknown[] = [];
      act(() => {
        conflicts = result.current.setCustomHotkey("app.askInbox", "Q");
      });
      expect(conflicts).toEqual([]);
      expect(h.setSetting).toHaveBeenCalledWith("custom_hotkeys", JSON.stringify({ "app.askInbox": "Q" }));
      expect(useShortcutStore.getState().customHotkeys).toEqual({ "app.askInbox": "Q" });
    });

    it("rejects a binding another shortcut uses", async () => {
      const { result } = renderHook(() => useCustomHotkeys(), { wrapper: Wrapper });
      await act(async () => {});
      let conflicts: { id: string }[] = [];
      act(() => {
        conflicts = result.current.setCustomHotkey("app.askInbox", "J");
      });
      expect(conflicts.map((c) => c.id)).toEqual(["nav.next"]);
      expect(h.setSetting).not.toHaveBeenCalled();
    });

    it("frees Delete for its own binding when a shortcut takes it", async () => {
      h.selectedThreadId = "t1";
      h.settings.custom_hotkeys = JSON.stringify({ "action.archive": "Delete" });
      await mount();
      press("Delete");
      await act(async () => {});
      expect(archiveThread).toHaveBeenCalledTimes(1);
      expect(trashThread).not.toHaveBeenCalled();
    });
  });

  it("fires once per key press in StrictMode", async () => {
    await mount({ strict: true });
    const askInbox = listen("velo-toggle-ask-inbox");
    press("i");
    press("g");
    press("s");
    expect(askInbox).toHaveBeenCalledTimes(1);
    expect(navigateToLabel).toHaveBeenCalledTimes(1);
  });
});
