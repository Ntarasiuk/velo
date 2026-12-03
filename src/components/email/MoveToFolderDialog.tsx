import { useCallback, useMemo } from "react";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@ui-sdk/react/command";
import { Modal } from "@/components/ui/Modal";
import { useLabelStore } from "@/stores/labelStore";
import { useAccountStore } from "@/stores/accountStore";
import { useThreadStore } from "@/stores/threadStore";
import {
  archiveThread,
  trashThread,
  spamThread,
  addThreadLabel,
  removeThreadLabel,
  moveThread,
} from "@/services/emailActions";
import {
  Inbox,
  Archive,
  Trash2,
  Ban,
  Search,
  Tag,
  Folder,
} from "lucide-react";

interface MoveToFolderDialogProps {
  isOpen: boolean;
  threadIds: string[];
  onClose: () => void;
}

interface Destination {
  id: string;
  label: string;
  icon: typeof Inbox;
  type: "system" | "label";
  /** For IMAP: the folder path to move to */
  folderPath?: string;
}

const SYSTEM_DESTINATIONS: Destination[] = [
  { id: "INBOX", label: "Inbox", icon: Inbox, type: "system" },
  { id: "__archive__", label: "Archive", icon: Archive, type: "system" },
  { id: "TRASH", label: "Trash", icon: Trash2, type: "system" },
  { id: "SPAM", label: "Spam", icon: Ban, type: "system" },
];

export function MoveToFolderDialog({
  isOpen,
  threadIds,
  onClose,
}: MoveToFolderDialogProps) {
  const labels = useLabelStore((s) => s.labels);
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const accounts = useAccountStore((s) => s.accounts);

  const account = useMemo(
    () => accounts.find((a) => a.id === activeAccountId),
    [accounts, activeAccountId],
  );
  const isImap = account?.provider === "imap";

  // Build the full destination list: system destinations + user labels
  const destinations = useMemo(() => {
    const userLabels: Destination[] = labels.map((l) => ({
      id: l.id,
      label: l.name,
      icon: Tag,
      type: "label" as const,
    }));
    return [...SYSTEM_DESTINATIONS, ...userLabels];
  }, [labels]);

  const handleSelect = useCallback(
    async (dest: Destination) => {
      if (!activeAccountId || threadIds.length === 0) return;
      onClose();

      for (const threadId of threadIds) {
        if (dest.id === "__archive__") {
          await archiveThread(activeAccountId, threadId, []);
        } else if (dest.id === "TRASH") {
          await trashThread(activeAccountId, threadId, []);
        } else if (dest.id === "SPAM") {
          await spamThread(activeAccountId, threadId, [], true);
        } else if (dest.id === "INBOX") {
          if (isImap) {
            await moveThread(activeAccountId, threadId, [], "INBOX");
          } else {
            // Gmail: add INBOX label (un-archive)
            await addThreadLabel(activeAccountId, threadId, "INBOX");
          }
        } else if (dest.type === "label") {
          if (isImap) {
            // IMAP: move to folder. The label's id is the folder path for IMAP accounts.
            await moveThread(activeAccountId, threadId, [], dest.id);
          } else {
            // Gmail: add destination label + remove from current location (archive)
            await addThreadLabel(activeAccountId, threadId, dest.id);
            // Remove INBOX to complete the "move" semantics
            const thread = useThreadStore
              .getState()
              .threads.find((t) => t.id === threadId);
            if (thread?.labelIds.includes("INBOX")) {
              await removeThreadLabel(activeAccountId, threadId, "INBOX");
            }
          }
        }
      }

      // Refresh thread list
      window.dispatchEvent(new Event("velo-sync-done"));
    },
    [activeAccountId, threadIds, isImap, onClose],
  );

  const handleAction = useCallback(
    (value: string) => {
      const dest = destinations.find((d) => d.id === value);
      if (dest) handleSelect(dest);
    },
    [destinations, handleSelect],
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Move to folder"
      width="w-full max-w-md"
      panelClassName="overflow-hidden"
      renderHeader={null}
    >
      <Command
        filter="contains"
        autoHighlight
        onAction={handleAction}
        className="w-full max-w-none border-0 rounded-none bg-transparent text-text-primary"
      >
        {/* Search input */}
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border-secondary">
          <Search className="size-4 text-text-tertiary shrink-0" aria-hidden="true" />
          <CommandInput
            aria-label="Move to folder or label"
            placeholder="Move to..."
            className="flex-1 h-auto bg-transparent text-sm text-text-primary placeholder:text-text-tertiary outline-none"
          />
        </div>

        <CommandEmpty className="px-3 py-4 text-center text-xs text-text-tertiary">
          No matching folders or labels
        </CommandEmpty>

        {/* Destination list */}
        <CommandList className="max-h-64 overflow-y-auto px-0 py-1">
          {destinations.map((dest) => {
            const Icon = dest.type === "system" ? dest.icon : Folder;
            return (
              <CommandItem
                key={dest.id}
                value={dest.id}
                label={dest.label}
                className="flex items-center gap-2.5 w-full px-3 py-1.5 text-sm text-left cursor-pointer rounded-none text-text-secondary transition-colors data-highlighted:bg-bg-selected data-highlighted:text-text-primary"
              >
                <Icon
                  className={
                    dest.type === "system"
                      ? "size-[15px] shrink-0 text-text-tertiary"
                      : "size-[15px] shrink-0 text-accent"
                  }
                  aria-hidden="true"
                />
                <span className="truncate">{dest.label}</span>
                {dest.type === "system" && (
                  <span className="ml-auto text-[10px] text-text-tertiary uppercase tracking-wider">
                    System
                  </span>
                )}
              </CommandItem>
            );
          })}
        </CommandList>
      </Command>

      {/* Footer hint */}
      <div className="flex items-center gap-3 px-3 py-1.5 border-t border-border-secondary text-[10px] text-text-tertiary">
        <span>
          <kbd className="px-1 py-0.5 rounded bg-bg-tertiary text-text-tertiary">
            ↑↓
          </kbd>{" "}
          navigate
        </span>
        <span>
          <kbd className="px-1 py-0.5 rounded bg-bg-tertiary text-text-tertiary">
            ↵
          </kbd>{" "}
          select
        </span>
        <span>
          <kbd className="px-1 py-0.5 rounded bg-bg-tertiary text-text-tertiary">
            esc
          </kbd>{" "}
          close
        </span>
      </div>
    </Modal>
  );
}
