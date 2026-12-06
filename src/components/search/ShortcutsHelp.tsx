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
    <div className="px-5 pt-2 pb-5 max-h-[60vh] overflow-y-auto space-y-5">
      {SHORTCUT_GROUPS.map((group) => (
        <div key={group}>
          <h3 className="text-[11px] font-semibold tracking-normal text-text-tertiary mb-1">
            {group}
          </h3>
          <div className="divide-y divide-border-secondary">
            {items
              .filter(({ appHotkey }) => appHotkey.meta?.group === group)
              .map(({ appHotkey }) => (
                <div
                  key={appHotkey.id}
                  className="flex h-8 items-center justify-between"
                >
                  <span className="text-[13px] text-text-primary">
                    {appHotkey.meta?.name}
                  </span>
                  <kbd className="font-sans text-[12px] tracking-wide text-text-secondary">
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
