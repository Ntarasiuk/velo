import { createStore } from "./createStore";
import type { CustomHotkeys } from "@tanstack/react-hotkeys";
import { migrateLegacyKeyMap } from "@/constants/shortcuts";
import { getSetting, setSetting } from "@/services/db/settings";

/** Custom bindings in TanStack Hotkeys form. */
const SETTINGS_KEY = "custom_hotkeys";
/** Pre-TanStack bindings ("g then i", "Ctrl+K"); read once to migrate, never written. */
const LEGACY_SETTINGS_KEY = "custom_shortcuts";

interface ShortcutState {
  /**
   * The user's bindings that differ from the defaults (null = unbound).
   * `undefined` until loaded. The HotkeysProvider is fed from here, and writes
   * back through `saveCustomHotkeys`.
   */
  customHotkeys: CustomHotkeys | undefined;
  loadCustomHotkeys: () => Promise<void>;
  saveCustomHotkeys: (custom: CustomHotkeys) => void;
}

export const useShortcutStore = createStore<ShortcutState>((set) => ({
  customHotkeys: undefined,

  loadCustomHotkeys: async () => {
    try {
      const raw = await getSetting(SETTINGS_KEY);
      if (raw) {
        set({ customHotkeys: JSON.parse(raw) as CustomHotkeys });
        return;
      }
      const legacy = await getSetting(LEGACY_SETTINGS_KEY);
      set({ customHotkeys: legacy ? migrateLegacyKeyMap(JSON.parse(legacy) as Record<string, unknown>) : {} });
    } catch {
      set({ customHotkeys: {} });
    }
  },

  saveCustomHotkeys: (custom) => {
    set({ customHotkeys: custom });
    setSetting(SETTINGS_KEY, JSON.stringify(custom)).catch(() => {});
  },
}));
