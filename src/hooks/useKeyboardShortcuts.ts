import { useMemo } from "react";
import { normalizeHotkey, useHotkeys, type HotkeyChord, type UseHotkeyDefinition } from "@tanstack/react-hotkeys";
import { useUIStore } from "@/stores/uiStore";
import { useThreadStore, threadAccountId } from "@/stores/threadStore";
import { useComposerStore } from "@/stores/composerStore";
import { useAccountStore } from "@/stores/accountStore";
import { useShortcutStore } from "@/stores/shortcutStore";
import { useContextMenuStore } from "@/stores/contextMenuStore";
import {
  appHotkeys,
  firesInInputs,
  getBoundChords,
  getEffectiveHotkey,
  SHORTCUT_IDS,
  type ShortcutId,
} from "@/constants/shortcuts";
import { navigateToLabel, navigateToThread, navigateBack, getActiveLabel, getSelectedThreadId } from "@/router/navigate";
import { archiveThread, trashThread, permanentDeleteThread, starThread, spamThread } from "@/services/emailActions";
import { deleteThread as deleteThreadFromDb, pinThread as pinThreadDb, unpinThread as unpinThreadDb, muteThread as muteThreadDb, unmuteThread as unmuteThreadDb } from "@/services/db/threads";
import { deleteDraftsForThread } from "@/services/gmail/draftDeletion";
import { getGmailClient } from "@/services/gmail/tokenManager";
import { getMessagesForThread } from "@/services/db/messages";
import { parseUnsubscribeUrl } from "@/components/email/MessageItem";
import { openUrl } from "@tauri-apps/plugin-opener";
import { refreshMail } from "@/services/gmail/syncManager";

/** Registered where their UI lives (ThreadView, InlineReply, Composer), not globally. */
const LOCAL_SHORTCUTS = new Set<ShortcutId>(["nav.msgNext", "nav.msgPrev", "app.send"]);
const GLOBAL_SHORTCUT_IDS = SHORTCUT_IDS.filter((id) => !LOCAL_SHORTCUTS.has(id));

const runAction = Object.fromEntries(
  GLOBAL_SHORTCUT_IDS.map((id) => [id, () => void executeAction(id)]),
) as Record<ShortcutId, () => void>;

const contextMenuOpen = () => !!useContextMenuStore.getState().menuType;
const contextMenuClosed = () => !contextMenuOpen();
const closeContextMenu = () => useContextMenuStore.getState().closeMenu();

/** A key that acts only while no shortcut is bound to it. */
const unclaimed = (chord: HotkeyChord, also: () => boolean = () => true) => {
  const normalized = normalizeHotkey(chord);
  return () => also() && !getBoundChords(useShortcutStore.getState().customHotkeys).has(normalized);
};

/** Arrows step through the list unless a thread fills the view; then ThreadView steps through messages. */
const arrowsMoveInList = () =>
  !(useUIStore.getState().readingPanePosition === "hidden" && getSelectedThreadId());

/** Cmd/Ctrl+K opens the palette as well as "/", unless the palette was rebound elsewhere. */
const paletteKeepsModK = () => {
  const palette = getEffectiveHotkey("app.commandPalette", useShortcutStore.getState().customHotkeys);
  return palette === null || palette === "/";
};

/** Fixed keys that aren't user-rebindable, as before. */
const FIXED_SHORTCUTS: UseHotkeyDefinition[] = [
  // Escape closes a context menu before anything else, even from a text field.
  { hotkey: "Escape", callback: closeContextMenu, options: { enabled: contextMenuOpen, ignoreInputs: false, conflictBehavior: "allow" } },
  { hotkey: "ArrowDown", callback: () => void executeAction("nav.next"), options: { enabled: arrowsMoveInList, ignoreInputs: true, conflictBehavior: "allow" } },
  { hotkey: "ArrowUp", callback: () => void executeAction("nav.prev"), options: { enabled: arrowsMoveInList, ignoreInputs: true, conflictBehavior: "allow" } },
  { hotkey: "F5", callback: runAction["app.syncFolder"], options: { enabled: unclaimed("F5"), ignoreInputs: false, conflictBehavior: "allow" } },
  { hotkey: "Delete", callback: runAction["action.delete"], options: { enabled: unclaimed("Delete"), ignoreInputs: true, conflictBehavior: "allow" } },
  { hotkey: "Backspace", callback: runAction["action.delete"], options: { enabled: unclaimed("Backspace"), ignoreInputs: true, conflictBehavior: "allow" } },
  { hotkey: "Mod+K", callback: runAction["app.commandPalette"], options: { enabled: unclaimed("Mod+K", paletteKeepsModK), conflictBehavior: "allow" } },
];

/**
 * Global keyboard shortcuts (Superhuman-inspired), registered with TanStack
 * Hotkeys from the user's bindings. Single keys and sequences ("g then i")
 * stay out of text fields; Ctrl/Cmd combos and F5 work everywhere.
 */
export function useKeyboardShortcuts() {
  const custom = useShortcutStore((s) => s.customHotkeys);

  const definitions = useMemo<UseHotkeyDefinition[]>(() => [
    ...FIXED_SHORTCUTS,
    ...GLOBAL_SHORTCUT_IDS.map((id): UseHotkeyDefinition => {
      const hotkey = getEffectiveHotkey(id, custom);
      return {
        hotkey: appHotkeys[id],
        callback: runAction[id],
        options: {
          ignoreInputs: hotkey ? !firesInInputs(hotkey) : true,
          // Settings rejects clashes between shortcuts; overlap with the fixed keys above is by design.
          conflictBehavior: "allow",
          ...(id === "nav.escape" && { enabled: contextMenuClosed }),
        },
      };
    }),
  ], [custom]);

  useHotkeys(definitions);
}

/** Renders nothing; keeps the global shortcuts' re-renders (on rebinding) out of App. */
export function KeyboardShortcuts() {
  useKeyboardShortcuts();
  return null;
}

async function executeAction(actionId: string): Promise<void> {
  const threads = useThreadStore.getState().threads;
  const selectedId = getSelectedThreadId();
  const currentIdx = threads.findIndex((t) => t.id === selectedId);
  const activeAccountId = useAccountStore.getState().activeAccountId;

  switch (actionId) {
    case "nav.next": {
      const nextIdx = Math.min(currentIdx + 1, threads.length - 1);
      if (threads[nextIdx]) {
        navigateToThread(threads[nextIdx].id);
      }
      break;
    }
    case "nav.prev": {
      const prevIdx = Math.max(currentIdx - 1, 0);
      if (threads[prevIdx]) {
        navigateToThread(threads[prevIdx].id);
      }
      break;
    }
    case "nav.open": {
      if (!selectedId && threads[0]) {
        navigateToThread(threads[0].id);
      }
      break;
    }
    case "nav.goInbox":
      navigateToLabel("inbox");
      break;
    case "nav.goStarred":
      navigateToLabel("starred");
      break;
    case "nav.goSent":
      navigateToLabel("sent");
      break;
    case "nav.goDrafts":
      navigateToLabel("drafts");
      break;
    case "nav.goPrimary":
      if (useUIStore.getState().inboxViewMode === "split") {
        navigateToLabel("inbox", { category: "Primary" });
      }
      break;
    case "nav.goUpdates":
      if (useUIStore.getState().inboxViewMode === "split") {
        navigateToLabel("inbox", { category: "Updates" });
      }
      break;
    case "nav.goPromotions":
      if (useUIStore.getState().inboxViewMode === "split") {
        navigateToLabel("inbox", { category: "Promotions" });
      }
      break;
    case "nav.goSocial":
      if (useUIStore.getState().inboxViewMode === "split") {
        navigateToLabel("inbox", { category: "Social" });
      }
      break;
    case "nav.goNewsletters":
      if (useUIStore.getState().inboxViewMode === "split") {
        navigateToLabel("inbox", { category: "Newsletters" });
      }
      break;
    case "nav.goTasks":
      navigateToLabel("tasks");
      break;
    case "nav.goAttachments":
      navigateToLabel("attachments");
      break;
    case "nav.escape": {
      if (useComposerStore.getState().isOpen) {
        useComposerStore.getState().closeComposer();
      } else if (useThreadStore.getState().selectedThreadIds.size > 0) {
        useThreadStore.getState().clearMultiSelect();
      } else if (selectedId) {
        navigateBack();
      }
      break;
    }
    case "action.compose":
      useComposerStore.getState().openComposer();
      break;
    case "action.reply": {
      if (selectedId) {
        const replyMode = useUIStore.getState().defaultReplyMode;
        window.dispatchEvent(new CustomEvent("velo-inline-reply", { detail: { mode: replyMode } }));
      }
      break;
    }
    case "action.replyAll":
      if (selectedId) {
        window.dispatchEvent(new CustomEvent("velo-inline-reply", { detail: { mode: "replyAll" } }));
      }
      break;
    case "action.forward":
      if (selectedId) {
        window.dispatchEvent(new CustomEvent("velo-inline-reply", { detail: { mode: "forward" } }));
      }
      break;
    case "action.archive": {
      const multiIds = useThreadStore.getState().selectedThreadIds;
      if (multiIds.size > 0 && activeAccountId) {
        const ids = [...multiIds];
        for (const id of ids) {
          await archiveThread(threadAccountId(id, activeAccountId), id, []);
        }
      } else if (selectedId && activeAccountId) {
        await archiveThread(activeAccountId, selectedId, []);
      }
      break;
    }
    case "action.delete": {
      const deleteLabelCtx = getActiveLabel();
      const isTrashView = deleteLabelCtx === "trash";
      const isDraftsView = deleteLabelCtx === "drafts";
      const multiDeleteIds = useThreadStore.getState().selectedThreadIds;
      if (multiDeleteIds.size > 0 && activeAccountId) {
        const ids = [...multiDeleteIds];
        for (const id of ids) {
          if (isTrashView) {
            await permanentDeleteThread(threadAccountId(id, activeAccountId), id, []);
            await deleteThreadFromDb(threadAccountId(id, activeAccountId), id);
          } else if (isDraftsView) {
            try {
              const client = await getGmailClient(activeAccountId);
              await deleteDraftsForThread(client, activeAccountId, id);
              useThreadStore.getState().removeThread(id);
            } catch (err) {
              console.error("Draft delete failed:", err);
            }
          } else {
            await trashThread(threadAccountId(id, activeAccountId), id, []);
          }
        }
      } else if (selectedId && activeAccountId) {
        if (isTrashView) {
          await permanentDeleteThread(activeAccountId, selectedId, []);
          await deleteThreadFromDb(activeAccountId, selectedId);
        } else if (isDraftsView) {
          try {
            const client = await getGmailClient(activeAccountId);
            await deleteDraftsForThread(client, activeAccountId, selectedId);
            useThreadStore.getState().removeThread(selectedId);
          } catch (err) {
            console.error("Draft delete failed:", err);
          }
        } else {
          await trashThread(activeAccountId, selectedId, []);
        }
      }
      break;
    }
    case "action.star": {
      if (selectedId && activeAccountId) {
        const thread = threads.find((t) => t.id === selectedId);
        if (thread) {
          await starThread(activeAccountId, selectedId, [], !thread.isStarred);
        }
      }
      break;
    }
    case "action.spam": {
      const isSpamView = getActiveLabel() === "spam";
      const multiSpamIds = useThreadStore.getState().selectedThreadIds;
      if (multiSpamIds.size > 0 && activeAccountId) {
        const ids = [...multiSpamIds];
        for (const id of ids) {
          await spamThread(threadAccountId(id, activeAccountId), id, [], !isSpamView);
        }
      } else if (selectedId && activeAccountId) {
        await spamThread(activeAccountId, selectedId, [], !isSpamView);
      }
      break;
    }
    case "action.pin": {
      if (selectedId && activeAccountId) {
        const thread = threads.find((t) => t.id === selectedId);
        if (thread) {
          const newPinned = !thread.isPinned;
          useThreadStore.getState().updateThread(selectedId, { isPinned: newPinned });
          try {
            if (newPinned) {
              await pinThreadDb(activeAccountId, selectedId);
            } else {
              await unpinThreadDb(activeAccountId, selectedId);
            }
          } catch (err) {
            console.error("Pin failed:", err);
            useThreadStore.getState().updateThread(selectedId, { isPinned: !newPinned });
          }
        }
      }
      break;
    }
    case "action.selectAll": {
      useThreadStore.getState().selectAll();
      break;
    }
    case "action.selectFromHere": {
      useThreadStore.getState().selectAllFromHere();
      break;
    }
    case "action.unsubscribe": {
      if (selectedId && activeAccountId) {
        try {
          const msgs = await getMessagesForThread(activeAccountId, selectedId);
          const unsubMsg = msgs.find((m) => m.list_unsubscribe);
          if (unsubMsg) {
            const url = parseUnsubscribeUrl(unsubMsg.list_unsubscribe!);
            if (url) {
              await openUrl(url);
              await archiveThread(activeAccountId, selectedId, []);
            }
          }
        } catch (err) {
          console.error("Unsubscribe failed:", err);
        }
      }
      break;
    }
    case "action.mute": {
      const multiMuteIds = useThreadStore.getState().selectedThreadIds;
      if (multiMuteIds.size > 0 && activeAccountId) {
        const ids = [...multiMuteIds];
        for (const id of ids) {
          const t = threads.find((thread) => thread.id === id);
          if (t?.isMuted) {
            await unmuteThreadDb(threadAccountId(id, activeAccountId), id);
            useThreadStore.getState().updateThread(id, { isMuted: false });
          } else {
            await muteThreadDb(threadAccountId(id, activeAccountId), id);
            await archiveThread(threadAccountId(id, activeAccountId), id, []);
          }
        }
      } else if (selectedId && activeAccountId) {
        const thread = threads.find((t) => t.id === selectedId);
        if (thread) {
          if (thread.isMuted) {
            await unmuteThreadDb(activeAccountId, selectedId);
            useThreadStore.getState().updateThread(selectedId, { isMuted: false });
          } else {
            await muteThreadDb(activeAccountId, selectedId);
            await archiveThread(activeAccountId, selectedId, []);
          }
        }
      }
      break;
    }
    case "action.createTaskFromEmail": {
      if (selectedId) {
        window.dispatchEvent(new CustomEvent("velo-extract-task", { detail: { threadId: selectedId } }));
      }
      break;
    }
    case "action.moveToFolder": {
      const multiMoveIds = useThreadStore.getState().selectedThreadIds;
      const moveThreadIds = multiMoveIds.size > 0 ? [...multiMoveIds] : selectedId ? [selectedId] : [];
      if (moveThreadIds.length > 0) {
        window.dispatchEvent(new CustomEvent("velo-move-to-folder", { detail: { threadIds: moveThreadIds } }));
      }
      break;
    }
    case "app.commandPalette":
      window.dispatchEvent(new Event("velo-toggle-command-palette"));
      break;
    case "app.toggleSidebar":
      useUIStore.getState().toggleSidebar();
      break;
    case "app.askInbox":
      window.dispatchEvent(new Event("velo-toggle-ask-inbox"));
      break;
    case "app.help":
      window.dispatchEvent(new Event("velo-toggle-shortcuts-help"));
      break;
    case "app.syncFolder": {
      const currentLabel = getActiveLabel();
      const ui = useUIStore.getState();
      ui.setSyncingFolder(currentLabel);
      void refreshMail().finally(() => ui.setSyncingFolder(null));
      break;
    }
  }
}
