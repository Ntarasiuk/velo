import { useEffect, useState, useCallback, useMemo, type ReactElement, type ReactNode } from "react";
import { ShieldQuestion, CornerUpLeft, SquareStack, Scissors, Kanban } from "lucide-react";
import { getPendingSenderCount } from "@/services/db/senderRules";
import { getPileCounts } from "@/services/db/threadExtras";
import { EXTRAS_CHANGED } from "@/services/threadExtrasActions";
import { useDroppable } from "@dnd-kit/core";
import { Button as UiButton } from "@ui-sdk/react/button";
import { Toggle } from "@ui-sdk/react/toggle";
import { IconButton } from "../ui/IconButton";
import { Tooltip } from "../ui/Tooltip";
import { AccountSwitcher } from "../accounts/AccountSwitcher";
import { LabelForm } from "../labels/LabelForm";
import { InputDialog } from "../ui/InputDialog";
import { useUIStore } from "@/stores/uiStore";
import { useAccountStore } from "@/stores/accountStore";
import { useLabelStore, type Label } from "@/stores/labelStore";
import { useContextMenuStore } from "@/stores/contextMenuStore";
import { useSmartFolderStore } from "@/stores/smartFolderStore";
import { useActiveLabel, useActiveCategory } from "@/hooks/useRouteNavigation";
import { navigateToLabel } from "@/router/navigate";
import {
  Inbox,
  Star,
  Clock,
  Send,
  FileEdit,
  Trash2,
  Ban,
  Mail,
  CheckSquare,
  Calendar,
  Settings,
  Plus,
  Tag,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Columns2,
  Bell,
  Users,
  Newspaper,
  Search,
  MailOpen,
  Paperclip,
  FolderSearch,
  Loader2,
  type LucideIcon,
} from "lucide-react";
import { useTaskStore } from "@/stores/taskStore";

interface SidebarProps {
  collapsed: boolean;
  onAddAccount: () => void;
}

export const ALL_NAV_ITEMS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: "inbox", label: "Inbox", icon: Inbox },
  { id: "screener", label: "Screener", icon: ShieldQuestion },
  { id: "reply-later", label: "Reply Later", icon: CornerUpLeft },
  { id: "set-aside", label: "Set Aside", icon: SquareStack },
  { id: "feed", label: "The Feed", icon: Newspaper },
  { id: "starred", label: "Starred", icon: Star },
  { id: "snoozed", label: "Snoozed", icon: Clock },
  { id: "sent", label: "Sent", icon: Send },
  { id: "drafts", label: "Drafts", icon: FileEdit },
  { id: "trash", label: "Trash", icon: Trash2 },
  { id: "spam", label: "Spam", icon: Ban },
  { id: "all", label: "All Mail", icon: Mail },
  { id: "tasks", label: "Tasks", icon: CheckSquare },
  { id: "calendar", label: "Calendar", icon: Calendar },
  { id: "attachments", label: "Attachments", icon: Paperclip },
  { id: "clips", label: "Clips", icon: Scissors },
  { id: "workflows", label: "Workflows", icon: Kanban },
  { id: "smart-folders", label: "Smart Folders", icon: FolderSearch },
  { id: "labels", label: "Labels", icon: Tag },
];

const CATEGORY_ITEMS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: "Primary", label: "Primary", icon: Inbox },
  { id: "Updates", label: "Updates", icon: Bell },
  { id: "Promotions", label: "Promotions", icon: Tag },
  { id: "Social", label: "Social", icon: Users },
  { id: "Newsletters", label: "Newsletters", icon: Newspaper },
];

// ui-sdk's default look gives every button a height, border, radius, background and weight; sidebar rows set their own.
const ROW_RESET = "h-auto border-0 rounded-none";

function rowStateClasses(isOver: boolean, isActive: boolean): string {
  if (isOver) return "bg-accent/20 ring-1 ring-accent text-sidebar-text font-normal";
  if (isActive) return "bg-accent/10 text-accent font-medium";
  return "bg-transparent font-normal hover:bg-sidebar-hover text-sidebar-text";
}

function rowLayoutClasses(collapsed: boolean): string {
  return collapsed ? "justify-center px-0" : "justify-start gap-3 px-3 text-left";
}

function withTooltip(tooltip: string | undefined, element: ReactElement): ReactElement {
  if (!tooltip) return element;
  return (
    <Tooltip content={tooltip} side="right" type="label">
      {element}
    </Tooltip>
  );
}

function DroppableNavItem({
  id,
  isActive,
  collapsed,
  onClick,
  onContextMenu,
  title,
  trailing,
  children,
}: {
  id: string;
  isActive: boolean;
  collapsed: boolean;
  onClick: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  title?: string;
  // Rendered beside the row button, not inside it: a button can't contain another control.
  trailing?: ReactNode;
  children: (isOver: boolean) => React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });

  return (
    <div ref={setNodeRef} className="relative">
      {withTooltip(
        title,
        <UiButton
          onClick={onClick}
          onContextMenu={onContextMenu}
          className={`${ROW_RESET} flex items-center w-full py-2 text-sm transition-colors press-scale ${rowLayoutClasses(collapsed)} ${
            trailing ? "pr-10" : ""
          } ${rowStateClasses(isOver, isActive)}`}
        >
          {children(isOver)}
        </UiButton>,
      )}
      {trailing && (
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex">{trailing}</div>
      )}
    </div>
  );
}

function DroppableLabelItem({
  label,
  isActive,
  collapsed,
  onClick,
  onContextMenu,
  onEditClick,
}: {
  label: Label;
  isActive: boolean;
  collapsed: boolean;
  onClick: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onEditClick: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: label.id });
  const initial = (label.name[0] ?? "?").toUpperCase();

  return (
    <div ref={setNodeRef} className="group relative">
      {withTooltip(
        collapsed ? label.name : undefined,
        <UiButton
          onClick={onClick}
          onContextMenu={onContextMenu}
          className={`${ROW_RESET} flex items-center w-full py-2 text-sm transition-colors ${rowLayoutClasses(collapsed)} ${
            collapsed ? "" : "pr-10"
          } ${rowStateClasses(isOver, isActive)}`}
        >
          {collapsed ? (
            <span
              className="w-7 h-7 rounded-md flex items-center justify-center text-xs font-semibold shrink-0"
              style={label.colorBg
                ? { backgroundColor: label.colorBg, color: label.colorFg ?? "#ffffff" }
                : undefined
              }
            >
              {label.colorBg ? (
                initial
              ) : (
                <Tag size={14} />
              )}
            </span>
          ) : (
            <>
              {label.colorBg ? (
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: label.colorBg }}
                />
              ) : (
                <Tag size={14} className="shrink-0" />
              )}
              <span className="flex-1 truncate">{label.name}</span>
            </>
          )}
        </UiButton>,
      )}
      {!collapsed && (
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex">
          <IconButton
            label="Edit label"
            icon={<Pencil className="size-3" />}
            size="xs"
            onClick={onEditClick}
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
          />
        </div>
      )}
    </div>
  );
}

const SMART_FOLDER_ICON_MAP: Record<string, LucideIcon> = {
  Search,
  MailOpen,
  Paperclip,
  Star,
  FolderSearch,
  Inbox,
  Clock,
  Tag,
};

function getSmartFolderIcon(iconName: string): LucideIcon {
  return SMART_FOLDER_ICON_MAP[iconName] ?? Search;
}

const LABELS_COLLAPSED_COUNT = 3;

export function Sidebar({ collapsed, onAddAccount }: SidebarProps) {
  const activeLabel = useActiveLabel();
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const sidebarNavConfig = useUIStore((s) => s.sidebarNavConfig);
  const taskIncompleteCount = useTaskStore((s) => s.incompleteCount);
  const inboxViewMode = useUIStore((s) => s.inboxViewMode);
  const setInboxViewMode = useUIStore((s) => s.setInboxViewMode);
  const activeCategory = useActiveCategory();
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  // Shared smart folders count every account in the all-accounts view.
  const countAccountId = useAccountStore((s) => (s.unifiedInbox && s.accounts.length > 1 ? null : s.activeAccountId));
  const labels = useLabelStore((s) => s.labels);
  const loadLabels = useLabelStore((s) => s.loadLabels);
  const deleteLabel = useLabelStore((s) => s.deleteLabel);
  const smartFolders = useSmartFolderStore((s) => s.folders);
  const smartFolderCounts = useSmartFolderStore((s) => s.unreadCounts);
  const loadSmartFolders = useSmartFolderStore((s) => s.loadFolders);
  const refreshSmartFolderCounts = useSmartFolderStore((s) => s.refreshUnreadCounts);
  const createSmartFolder = useSmartFolderStore((s) => s.createFolder);
  const SECTION_IDS = new Set(["smart-folders", "labels"]);

  const { visibleNavItems, showSmartFolders, showLabels } = useMemo(() => {
    if (!sidebarNavConfig) {
      const navOnly = ALL_NAV_ITEMS.filter((i) => !SECTION_IDS.has(i.id));
      return { visibleNavItems: navOnly, showSmartFolders: true, showLabels: true };
    }
    const itemMap = new Map(ALL_NAV_ITEMS.map((item) => [item.id, item]));
    const result: typeof ALL_NAV_ITEMS = [];
    const seen = new Set<string>();
    let smartFoldersVisible = true;
    let labelsVisible = true;
    for (const entry of sidebarNavConfig) {
      seen.add(entry.id);
      if (entry.id === "smart-folders") { smartFoldersVisible = entry.visible; continue; }
      if (entry.id === "labels") { labelsVisible = entry.visible; continue; }
      if (entry.visible && itemMap.has(entry.id)) {
        result.push(itemMap.get(entry.id)!);
      }
    }
    // Append any new items not present in the saved config
    for (const item of ALL_NAV_ITEMS) {
      if (!seen.has(item.id) && !SECTION_IDS.has(item.id)) result.push(item);
    }
    return { visibleNavItems: result, showSmartFolders: smartFoldersVisible, showLabels: labelsVisible };
  }, [sidebarNavConfig]);

  const [labelsExpanded, setLabelsExpanded] = useState(false);

  // Counts for the Screener and the two piles.
  const [heyCounts, setHeyCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    const refresh = () => {
      Promise.all([getPendingSenderCount(), getPileCounts()])
        .then(([pending, piles]) =>
          setHeyCounts({ screener: pending, "reply-later": piles.reply_later, "set-aside": piles.set_aside }),
        )
        .catch(() => {});
    };
    refresh();
    window.addEventListener(EXTRAS_CHANGED, refresh);
    return () => window.removeEventListener(EXTRAS_CHANGED, refresh);
  }, []);

  // Inline label editing state
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [showNewLabelForm, setShowNewLabelForm] = useState(false);

  const openMenu = useContextMenuStore((s) => s.openMenu);
  const isSyncingFolder = useUIStore((s) => s.isSyncingFolder);

  const handleNavContextMenu = useCallback((e: React.MouseEvent, navId: string) => {
    e.preventDefault();
    openMenu("sidebarNav", { x: e.clientX, y: e.clientY }, { navId });
  }, [openMenu]);

  // Load labels when active account changes
  useEffect(() => {
    if (activeAccountId) {
      loadLabels(activeAccountId);
    }
  }, [activeAccountId, loadLabels]);

  // Load smart folders when active account changes
  useEffect(() => {
    loadSmartFolders(activeAccountId ?? undefined);
  }, [activeAccountId, loadSmartFolders]);
  // Counted once the folders have loaded, and again when the account scope changes.
  const smartFolderTotal = useSmartFolderStore((s) => s.folders.length);
  useEffect(() => {
    if (activeAccountId && smartFolderTotal > 0) refreshSmartFolderCounts(countAccountId);
  }, [activeAccountId, countAccountId, smartFolderTotal, refreshSmartFolderCounts]);

  // Reload labels and smart folder counts on sync completion (debounced to avoid waterfall from multiple emitters)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handler = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (activeAccountId) {
          loadLabels(activeAccountId);
          refreshSmartFolderCounts(countAccountId);
        }
        useUIStore.getState().setSyncingFolder(null);
      }, 500);
    };
    window.addEventListener("velo-sync-done", handler);
    return () => {
      window.removeEventListener("velo-sync-done", handler);
      if (timer) clearTimeout(timer);
    };
  }, [activeAccountId, countAccountId, loadLabels, refreshSmartFolderCounts]);

  const handleDeleteLabel = useCallback(async (labelId: string) => {
    if (!activeAccountId) return;
    try {
      await deleteLabel(activeAccountId, labelId);
      if (editingLabelId === labelId) setEditingLabelId(null);
    } catch {
      // Silently fail in sidebar — user can use Settings for detailed errors
    }
  }, [activeAccountId, deleteLabel, editingLabelId]);

  const handleFormDone = useCallback(() => {
    setEditingLabelId(null);
    setShowNewLabelForm(false);
  }, []);

  const handleEditLabel = useCallback((labelId: string) => {
    setShowNewLabelForm(false);
    setEditingLabelId(labelId);
  }, []);

  const handleLabelContextMenu = useCallback((e: React.MouseEvent, labelId: string) => {
    e.preventDefault();
    openMenu("sidebarLabel", { x: e.clientX, y: e.clientY }, {
      labelId,
      onEdit: () => handleEditLabel(labelId),
      onDelete: () => handleDeleteLabel(labelId),
    });
  }, [openMenu, handleEditLabel, handleDeleteLabel]);

  const handleAddLabel = useCallback(() => {
    setEditingLabelId(null);
    setShowNewLabelForm(true);
  }, []);

  const [showSmartFolderModal, setShowSmartFolderModal] = useState(false);

  const handleAddSmartFolder = useCallback(() => {
    setShowSmartFolderModal(true);
  }, []);

  const editingLabel = editingLabelId ? labels.find((l) => l.id === editingLabelId) ?? null : null;

  return (
    <aside
      className={`no-select flex flex-col bg-sidebar-bg text-sidebar-text border-r border-border-primary transition-all duration-200 glass-panel ${
        collapsed ? "w-16" : "w-60"
      }`}
    >
      <AccountSwitcher collapsed={collapsed} onAddAccount={onAddAccount} />


      <nav className="flex-1 overflow-y-auto py-2">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const isInbox = item.id === "inbox";
          return (
            <div key={item.id}>
              <DroppableNavItem
                id={item.id}
                isActive={isInbox ? (activeLabel === "inbox" && (inboxViewMode === "unified" || activeCategory === "Primary")) : activeLabel === item.id}
                collapsed={collapsed}
                onClick={() => {
                  if (isInbox && inboxViewMode === "split") {
                    navigateToLabel(item.id, { category: "Primary" });
                  } else {
                    navigateToLabel(item.id);
                  }
                }}
                onContextMenu={(e) => handleNavContextMenu(e, item.id)}
                title={collapsed ? item.label : undefined}
                trailing={isInbox && !collapsed ? (
                  <Tooltip
                    content={inboxViewMode === "split" ? "Switch to unified inbox" : "Switch to split inbox"}
                    side="right"
                    type="description"
                  >
                    <Toggle
                      aria-label="Split inbox"
                      pressed={inboxViewMode === "split"}
                      onPressedChange={(pressed) => setInboxViewMode(pressed ? "split" : "unified")}
                      className={`size-6 h-6 p-0 border-0 rounded transition-colors ${
                        inboxViewMode === "split"
                          ? "bg-transparent text-accent hover:bg-accent/10"
                          : "bg-transparent text-sidebar-text/40 hover:text-sidebar-text hover:bg-sidebar-hover"
                      }`}
                    >
                      <Columns2 className="size-3.5" aria-hidden="true" />
                    </Toggle>
                  </Tooltip>
                ) : undefined}
              >
                {() => (
                  <>
                    {isSyncingFolder === item.id ? (
                      <Loader2 className="size-4.5 shrink-0 animate-spin text-accent" />
                    ) : (
                      <Icon className="size-4.5 shrink-0" />
                    )}
                    {!collapsed && (
                      <span className="flex-1 truncate">{item.label}</span>
                    )}
                    {!collapsed && (heyCounts[item.id] ?? 0) > 0 && (
                      <span className="text-[0.625rem] bg-accent/15 text-accent px-1.5 rounded-full leading-normal">
                        {heyCounts[item.id]}
                      </span>
                    )}
                    {item.id === "tasks" && taskIncompleteCount > 0 && !collapsed && (
                      <span className="text-[0.625rem] bg-accent/15 text-accent px-1.5 rounded-full leading-normal">
                        {taskIncompleteCount}
                      </span>
                    )}
                  </>
                )}
              </DroppableNavItem>
              {/* Category sub-items when split mode is active */}
              {isInbox && inboxViewMode === "split" && !collapsed && (
                <div>
                  {CATEGORY_ITEMS.map((cat) => {
                    const CatIcon = cat.icon;
                    const isCatActive = activeLabel === "inbox" && activeCategory === cat.id;
                    return (
                      <UiButton
                        key={cat.id}
                        onClick={() => {
                          navigateToLabel("inbox", { category: cat.id });
                        }}
                        className={`${ROW_RESET} flex items-center justify-start gap-2 w-full py-1.5 pl-7 pr-3 text-left text-[0.8125rem] bg-transparent transition-colors ${
                          isCatActive
                            ? "text-accent font-medium"
                            : "font-normal text-sidebar-text/70 hover:text-sidebar-text hover:bg-sidebar-hover"
                        }`}
                      >
                        <CatIcon size={14} className="shrink-0" />
                        <span className="flex-1 truncate">{cat.label}</span>
                      </UiButton>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {/* Smart Folders */}
        {showSmartFolders && (smartFolders.length > 0 || !collapsed) && (
          <>
            {!collapsed && (
              <div className="flex items-center justify-between px-3 pt-4 pb-1">
                <span className="text-xs font-medium text-sidebar-text/60 uppercase tracking-wider">
                  Smart Folders
                </span>
                <IconButton
                  label="Add smart folder"
                  icon={<Plus className="size-3.5" />}
                  size="xs"
                  onClick={handleAddSmartFolder}
                />
              </div>
            )}
            {smartFolders.map((folder) => {
              const Icon = getSmartFolderIcon(folder.icon);
              const isActive = activeLabel === `smart-folder:${folder.id}`;
              const count = smartFolderCounts[folder.id] ?? 0;
              return (
                <div key={folder.id}>
                  {withTooltip(
                    collapsed ? folder.name : undefined,
                    <UiButton
                      onClick={() => navigateToLabel(`smart-folder:${folder.id}`)}
                      className={`${ROW_RESET} flex items-center w-full py-2 text-sm transition-colors press-scale ${rowLayoutClasses(collapsed)} ${rowStateClasses(false, isActive)}`}
                    >
                      <Icon
                        className="size-4.5 shrink-0"
                        style={folder.color ? { color: folder.color } : undefined}
                      />
                      {!collapsed && (
                        <>
                          <span className="flex-1 truncate">{folder.name}</span>
                          {count > 0 && (
                            <span className="text-[0.625rem] bg-accent/15 text-accent px-1.5 rounded-full leading-normal">
                              {count}
                            </span>
                          )}
                        </>
                      )}
                    </UiButton>,
                  )}
                </div>
              );
            })}
          </>
        )}

        {/* User labels */}
        {showLabels && (labels.length > 0 || !collapsed) && (
          <>
            {!collapsed && (
              <div className="flex items-center justify-between px-3 pt-4 pb-1">
                <span className="text-xs font-medium text-sidebar-text/60 uppercase tracking-wider">
                  Labels
                </span>
                <IconButton
                  label="Add label"
                  icon={<Plus className="size-3.5" />}
                  size="xs"
                  onClick={handleAddLabel}
                />
              </div>
            )}
            {/* Always-visible labels */}
            {labels.slice(0, LABELS_COLLAPSED_COUNT).map((label) => (
              <div key={label.id}>
                <DroppableLabelItem
                  label={label}
                  isActive={activeLabel === label.id}
                  collapsed={collapsed}
                  onClick={() => navigateToLabel(label.id)}
                  onContextMenu={(e) => handleLabelContextMenu(e, label.id)}
                  onEditClick={() => handleEditLabel(label.id)}
                />
                {editingLabelId === label.id && activeAccountId && !collapsed && (
                  <LabelForm
                    accountId={activeAccountId}
                    label={editingLabel}
                    onDone={handleFormDone}
                    variant="sidebar"
                  />
                )}
              </div>
            ))}
            {/* Collapsible labels with accordion animation */}
            {labels.length > LABELS_COLLAPSED_COUNT && (
              <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${labelsExpanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
                <div className="overflow-hidden">
                  {labels.slice(LABELS_COLLAPSED_COUNT).map((label) => (
                    <div key={label.id}>
                      <DroppableLabelItem
                        label={label}
                        isActive={activeLabel === label.id}
                        collapsed={collapsed}
                        onClick={() => navigateToLabel(label.id)}
                        onContextMenu={(e) => handleLabelContextMenu(e, label.id)}
                        onEditClick={() => handleEditLabel(label.id)}
                      />
                      {editingLabelId === label.id && activeAccountId && !collapsed && (
                        <LabelForm
                          accountId={activeAccountId}
                          label={editingLabel}
                          onDone={handleFormDone}
                          variant="sidebar"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {!collapsed && labels.length > LABELS_COLLAPSED_COUNT && (
              <UiButton
                onClick={() => setLabelsExpanded((v) => !v)}
                aria-expanded={labelsExpanded}
                className={`${ROW_RESET} flex items-center justify-start gap-2 w-full px-3 py-1.5 text-xs font-normal bg-transparent text-sidebar-text/60 hover:bg-transparent hover:text-sidebar-text transition-colors`}
              >
                {labelsExpanded ? (
                  <>
                    <ChevronUp className="size-3" />
                    <span>Show less</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="size-3" />
                    <span>{labels.length - LABELS_COLLAPSED_COUNT} more</span>
                  </>
                )}
              </UiButton>
            )}
            {/* New label form at bottom of list */}
            {showNewLabelForm && activeAccountId && !collapsed && (
              <LabelForm
                accountId={activeAccountId}
                onDone={handleFormDone}
                variant="sidebar"
              />
            )}
          </>
        )}
      </nav>

      {/* Bottom bar: Settings + collapse toggle */}
      <div className={`py-2 border-t border-border-primary flex ${collapsed ? "flex-col items-center gap-1 px-2" : "items-center gap-1 px-3"}`}>
        {withTooltip(
          collapsed ? "Settings" : undefined,
          <UiButton
            onClick={() => navigateToLabel("settings")}
            className={`h-auto border-0 flex items-center text-sm rounded-md transition-colors ${
              collapsed ? "p-2 justify-center" : "justify-start gap-3 flex-1 px-3 py-2 text-left"
            } ${rowStateClasses(false, activeLabel === "settings")}`}
          >
            <Settings className="size-4.5 shrink-0" />
            {!collapsed && <span>Settings</span>}
          </UiButton>,
        )}
        {withTooltip(
          "Help",
          <UiButton
            onClick={() => navigateToLabel("help")}
            className={`h-auto border-0 flex items-center justify-center text-sm rounded-md p-2 transition-colors ${rowStateClasses(false, activeLabel === "help")}`}
          >
            <HelpCircle className="size-4.5 shrink-0" />
          </UiButton>,
        )}
        <IconButton
          label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          icon={collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          size="md"
          tooltipSide={collapsed ? "right" : "top"}
          onClick={toggleSidebar}
        />
      </div>

      <InputDialog
        isOpen={showSmartFolderModal}
        onClose={() => setShowSmartFolderModal(false)}
        onSubmit={(values) => {
          createSmartFolder(
            values.name!.trim(),
            values.query!.trim(),
            activeAccountId ?? undefined,
          );
        }}
        title="New Smart Folder"
        fields={[
          { key: "name", label: "Name", placeholder: "e.g. Unread from boss" },
          { key: "query", label: "Search query", placeholder: "e.g. is:unread from:boss" },
        ]}
      />

      {/* Pending operations indicator */}
      <PendingOpsIndicator collapsed={collapsed} />
    </aside>
  );
}

function PendingOpsIndicator({ collapsed }: { collapsed: boolean }) {
  const pendingOpsCount = useUIStore((s) => s.pendingOpsCount);
  if (pendingOpsCount <= 0) return null;

  return (
    <div className="px-3 py-2 border-t border-border-primary">
      {collapsed ? (
        <div className="flex justify-center">
          <span className="bg-accent/20 text-accent text-xs font-medium px-1.5 py-0.5 rounded-full">{pendingOpsCount}</span>
        </div>
      ) : (
        <div className="text-xs text-text-secondary">
          {pendingOpsCount} pending {pendingOpsCount === 1 ? "change" : "changes"}
        </div>
      )}
    </div>
  );
}
