import { useAppHotkeyList, useFormatForDisplay } from "@tanstack/react-hotkeys";
import { SHORTCUT_GROUPS } from "@/constants/shortcuts";
import { Modal } from "@/components/ui/Modal";

interface ShortcutsHelpProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ShortcutsHelp({ isOpen, onClose }: ShortcutsHelpProps) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Keyboard Shortcuts" width="w-full max-w-lg" zIndex="z-[60]">
      {/* Mounted only while open: the list re-renders on every hotkey registration change. */}
      {isOpen && <ShortcutsList />}
    </Modal>
  );
}

function ShortcutsList() {
  const items = useAppHotkeyList();
  const format = useFormatForDisplay();

  return (
    <div className="p-4 max-h-[60vh] overflow-y-auto space-y-4">
      {SHORTCUT_GROUPS.map((group) => (
        <div key={group}>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-text-tertiary mb-2">
            {group}
          </h3>
          <div className="space-y-1">
            {items
              .filter(({ appHotkey }) => appHotkey.meta?.group === group)
              .map(({ appHotkey }) => (
                <div
                  key={appHotkey.id}
                  className="flex items-center justify-between py-1"
                >
                  <span className="text-sm text-text-secondary">
                    {appHotkey.meta?.name}
                  </span>
                  <kbd className="text-xs text-text-tertiary bg-bg-tertiary px-2 py-0.5 rounded font-mono">
                    {appHotkey.hotkey ? format(appHotkey.hotkey, { sequenceSeparator: " then " }) : "Unassigned"}
                  </kbd>
                </div>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}
