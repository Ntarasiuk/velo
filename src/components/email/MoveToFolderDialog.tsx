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
        <div className="flex items-center gap-2 px-4 h-11 border-b border-border-secondary">
          <Search className="size-4 text-text-tertiary shrink-0" aria-hidden="true" />
          <CommandInput
            aria-label="Move to folder or label"
            placeholder="Move to..."
            className="flex-1 h-auto border-0 shadow-none p-0 bg-transparent text-[15px] text-text-primary placeholder:text-text-tertiary outline-none focus-visible:outline-none"
          />
        </div>

        <CommandEmpty className="px-3 py-6 text-center text-[13px] text-text-tertiary">
          No matching folders or labels
        </CommandEmpty>

        {/* Destination list */}
        <CommandList className="max-h-64 overflow-y-auto p-1.5">
          {destinations.map((dest) => {
            const Icon = dest.type === "system" ? dest.icon : Folder;
            return (
              <CommandItem
                key={dest.id}
                value={dest.id}
                label={dest.label}
                className="group/item flex items-center gap-2.5 w-full h-7 min-h-7 px-2.5 text-[13px] text-left cursor-default rounded-[6px] text-text-primary data-highlighted:bg-accent data-highlighted:text-white"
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
                  <span className="ml-auto text-[11px] text-text-tertiary group-data-highlighted/item:text-white/70">
                    System
                  </span>
                )}
              </CommandItem>
            );
          })}
        </CommandList>
      </Command>

      {/* Footer hint */}
      <div className="flex items-center gap-3 px-4 h-8 border-t border-border-secondary text-[11px] text-text-tertiary">
        <span>
          <kbd className="font-sans text-text-secondary">
            ↑↓
          </kbd>{" "}
          navigate
        </span>
        <span>
          <kbd className="font-sans text-text-secondary">
            ↵
          </kbd>{" "}
          select
        </span>
        <span>
          <kbd className="font-sans text-text-secondary">
            esc
          </kbd>{" "}
          close
        </span>
      </div>
    </Modal>
  );
}
