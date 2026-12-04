import { useEffect, type ReactNode } from "react";
import { HotkeysProvider, type HotkeysProviderOptions } from "@tanstack/react-hotkeys";
import { appHotkeys } from "@/constants/shortcuts";
import { useShortcutStore } from "@/stores/shortcutStore";

/**
 * Root of every window's keyboard shortcuts: declares the app hotkeys and
 * applies the user's saved bindings, saving them again when Settings changes one.
 */
export function ShortcutsProvider({ children, defaultOptions }: { children: ReactNode; defaultOptions?: HotkeysProviderOptions }) {
  const customHotkeys = useShortcutStore((s) => s.customHotkeys);
  const saveCustomHotkeys = useShortcutStore((s) => s.saveCustomHotkeys);

  useEffect(() => {
    void useShortcutStore.getState().loadCustomHotkeys();
  }, []);

  return (
    <HotkeysProvider
      appHotkeys={appHotkeys}
      customHotkeys={customHotkeys}
      onCustomHotkeysChange={saveCustomHotkeys}
      defaultOptions={defaultOptions}
    >
      {children}
    </HotkeysProvider>
  );
}
