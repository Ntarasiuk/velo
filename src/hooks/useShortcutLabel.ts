import { useCallback } from "react";
import { useFormatForDisplay } from "@tanstack/react-hotkeys";
import { getEffectiveHotkey, type ShortcutId } from "@/constants/shortcuts";
import { useShortcutStore } from "@/stores/shortcutStore";

/**
 * Returns a function that labels a shortcut's current binding for display
 * ("⌘ R" on macOS, "Ctrl+R" elsewhere), or undefined when it's unbound.
 * Works without a HotkeysProvider, so tooltips render in isolation too.
 */
export function useShortcutLabel(): (id: ShortcutId) => string | undefined {
  const custom = useShortcutStore((s) => s.customHotkeys);
  const format = useFormatForDisplay();
  return useCallback(
    (id: ShortcutId) => {
      const hotkey = getEffectiveHotkey(id, custom);
      return hotkey ? format(hotkey) : undefined;
    },
    [custom, format],
  );
}
