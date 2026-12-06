import { useState, useCallback, useEffect, useMemo } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
} from "@ui-sdk/react/command";
import { Modal } from "@/components/ui/Modal";
import { useUIStore } from "@/stores/uiStore";
import { useComposerStore } from "@/stores/composerStore";
import { useThreadStore } from "@/stores/threadStore";
import { useAccountStore } from "@/stores/accountStore";
import { getGmailClient } from "@/services/gmail/tokenManager";
import { getTemplatesForAccount, type DbTemplate } from "@/services/db/templates";
import { useActiveLabel } from "@/hooks/useRouteNavigation";
import { navigateToLabel, navigateBack, getSelectedThreadId } from "@/router/navigate";
import { useShortcutLabel } from "@/hooks/useShortcutLabel";
import type { ShortcutId } from "@/constants/shortcuts";

interface PaletteCommand {
  id: string;
  label: string;
  shortcutId?: ShortcutId;
  category: string;
  action: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
}

export function CommandPalette({ isOpen, onClose }: CommandPaletteProps) {
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const setTheme = useUIStore((s) => s.setTheme);
  const openComposer = useComposerStore((s) => s.openComposer);
  const activeLabel = useActiveLabel();
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const [templates, setTemplates] = useState<DbTemplate[]>([]);
  const shortcutLabel = useShortcutLabel();

  useEffect(() => {
    if (!isOpen || !activeAccountId) return;
    getTemplatesForAccount(activeAccountId).then(setTemplates);
  }, [isOpen, activeAccountId]);

  const commands: PaletteCommand[] = useMemo(() => [
    // Navigation
    { id: "go-inbox", label: "Go to Inbox", shortcutId: "nav.goInbox", category: "Navigation", action: () => { navigateToLabel("inbox"); onClose(); } },
    { id: "go-starred", label: "Go to Starred", shortcutId: "nav.goStarred", category: "Navigation", action: () => { navigateToLabel("starred"); onClose(); } },
    { id: "go-sent", label: "Go to Sent", shortcutId: "nav.goSent", category: "Navigation", action: () => { navigateToLabel("sent"); onClose(); } },
    { id: "go-drafts", label: "Go to Drafts", shortcutId: "nav.goDrafts", category: "Navigation", action: () => { navigateToLabel("drafts"); onClose(); } },
    { id: "go-snoozed", label: "Go to Snoozed", category: "Navigation", action: () => { navigateToLabel("snoozed"); onClose(); } },
    { id: "go-trash", label: "Go to Trash", category: "Navigation", action: () => { navigateToLabel("trash"); onClose(); } },
    { id: "go-all", label: "Go to All Mail", category: "Navigation", action: () => { navigateToLabel("all"); onClose(); } },

    // Actions
    { id: "compose", label: "Compose New Email", shortcutId: "action.compose", category: "Actions", action: () => { openComposer(); onClose(); } },
    { id: "deselect", label: "Close Thread", shortcutId: "nav.escape", category: "Actions", action: () => { navigateBack(); onClose(); } },
    { id: "spam", label: activeLabel === "spam" ? "Not Spam" : "Report Spam", shortcutId: "action.spam", category: "Actions", action: async () => {
      onClose();
      const selectedId = getSelectedThreadId();
      const accountId = useAccountStore.getState().activeAccountId;
      if (!selectedId || !accountId) return;
      try {
        const client = await getGmailClient(accountId);
        if (activeLabel === "spam") {
          await client.modifyThread(selectedId, ["INBOX"], ["SPAM"]);
        } else {
          await client.modifyThread(selectedId, ["SPAM"], ["INBOX"]);
        }
        useThreadStore.getState().removeThread(selectedId);
      } catch (err) {
        console.error("Spam action failed:", err);
      }
    } },

    // Tasks
    { id: "task-create", label: "Create Task", category: "Tasks", action: () => {
      onClose();
      useUIStore.getState().setTaskSidebarVisible(true);
    } },
    { id: "task-extract", label: "Create Task from Email (AI)", shortcutId: "action.createTaskFromEmail", category: "Tasks", action: () => {
      onClose();
      const threadId = getSelectedThreadId();
      if (threadId) {
        window.dispatchEvent(new CustomEvent("velo-extract-task", { detail: { threadId } }));
      }
    } },
    { id: "task-view", label: "View Tasks", shortcutId: "nav.goTasks", category: "Tasks", action: () => { navigateToLabel("tasks"); onClose(); } },
    { id: "task-toggle-panel", label: "Toggle Task Panel", category: "Tasks", action: () => { useUIStore.getState().toggleTaskSidebar(); onClose(); } },

    // AI
    { id: "ask-ai", label: "Ask AI about your inbox", category: "AI", action: () => { onClose(); window.dispatchEvent(new Event("velo-toggle-ask-inbox")); } },

    // Settings
    { id: "toggle-sidebar", label: "Toggle Sidebar", shortcutId: "app.toggleSidebar", category: "Settings", action: () => { toggleSidebar(); onClose(); } },
    { id: "theme-light", label: "Switch to Light Theme", category: "Settings", action: () => { setTheme("light"); onClose(); } },
    { id: "theme-dark", label: "Switch to Dark Theme", category: "Settings", action: () => { setTheme("dark"); onClose(); } },
    { id: "theme-system", label: "Use System Theme", category: "Settings", action: () => { setTheme("system"); onClose(); } },

    // Templates
    ...templates.map((tmpl) => ({
      id: `template-${tmpl.id}`,
      label: `Insert: ${tmpl.name}`,
      category: "Templates",
      action: () => {
        openComposer({
          mode: "new" as const,
          to: [],
          subject: tmpl.subject ?? "",
          bodyHtml: tmpl.body_html,
        });
        onClose();
      },
    })),
  ], [onClose, openComposer, activeLabel, toggleSidebar, setTheme, templates]);

  const commandById = useMemo(() => new Map(commands.map((c) => [c.id, c])), [commands]);
  const categories = useMemo(() => [...new Set(commands.map((c) => c.category))], [commands]);

  const handleAction = useCallback(
    (value: string) => {
      commandById.get(value)?.action();
    },
    [commandById],
  );

  const handleInputKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // Escape closes the palette outright, as before, instead of first clearing the search.
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    },
    [onClose],
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Command palette"
      renderHeader={null}
      width="w-full max-w-lg"
      panelClassName="mt-[15vh] overflow-hidden bg-(--color-bg-popup)! backdrop-blur-xl backdrop-saturate-150"
    >
      <Command onAction={handleAction} filter={matchLabelOrCategory} className="w-full max-w-none border-0 rounded-none bg-transparent">
        <div className="px-4 h-12 flex items-center border-b border-border-secondary">
          <CommandInput
            aria-label="Search commands"
            placeholder="Type a command..."
            onKeyDown={handleInputKeyDown}
            className="w-full h-auto p-0 border-0 bg-transparent text-[17px] tracking-[-0.01em] text-text-primary outline-none shadow-none focus-visible:outline-none placeholder:text-text-tertiary"
          />
        </div>
        <CommandEmpty className="px-4 py-8 text-center text-[13px] text-text-tertiary">No commands found</CommandEmpty>
        <CommandList className="max-h-80 overflow-y-auto p-1.5">
          {categories.map((cat) => (
            <CommandGroup key={cat}>
              <CommandGroupLabel className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-normal text-text-tertiary">
                {cat}
              </CommandGroupLabel>
              {commands
                .filter((c) => c.category === cat)
                .map((cmd) => (
                  <CommandItem
                    key={cmd.id}
                    value={cmd.id}
                    label={cmd.label}
                    keywords={[cmd.category]}
                    className="group/item h-7 min-h-7 rounded-[6px] px-2.5 justify-between text-[13px] data-highlighted:bg-accent data-highlighted:text-white"
                  >
                    <span className="text-text-primary group-data-highlighted/item:text-white">{cmd.label}</span>
                    <ShortcutHint label={cmd.shortcutId && shortcutLabel(cmd.shortcutId)} />
                  </CommandItem>
                ))}
            </CommandGroup>
          ))}
        </CommandList>
      </Command>
    </Modal>
  );
}

function matchLabelOrCategory(item: { label: string; keywords?: string[] }, query: string): boolean {
  const q = query.toLowerCase();
  return item.label.toLowerCase().includes(q) || !!item.keywords?.some((k) => k.toLowerCase().includes(q));
}

function ShortcutHint({ label }: { label: string | undefined }) {
  if (!label) return null;
  return (
    <kbd className="font-sans text-[12px] tracking-wide text-text-tertiary group-data-highlighted/item:text-white/70">
      {label}
    </kbd>
  );
}
