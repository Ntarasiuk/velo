import { useEffect, useState, useCallback, useMemo, type ReactElement, type ReactNode } from "react";
import { countNeedsYou } from "@/services/db/decisions";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CircleAlert, ShieldQuestion, CornerUpLeft, SquareStack, Scissors, Kanban } from "lucide-react";
import { getPendingSenderCount } from "@/services/db/senderRules";
import { getPileCounts } from "@/services/db/threadExtras";
import { getCategoryUnreadCounts } from "@/services/db/threadCategories";
import { queryKeys } from "@/services/query/keys";
import { useDroppable } from "@dnd-kit/core";
import { Button as UiButton } from "@ui-sdk/react/button";
import { IconButton } from "../ui/IconButton";
import { Tooltip } from "../ui/Tooltip";
import { AccountSwitcher } from "../accounts/AccountSwitcher";
import { LabelForm } from "../labels/LabelForm";
import { InputDialog } from "../ui/InputDialog";
import { useUIStore } from "@/stores/uiStore";
import { useAccountStore } from "@/stores/accountStore";
import { useLabelStore, type Label } from "@/stores/labelStore";
import { useContextMenuStore } from "@/stores/contextMenuStore";
import { countSmartFolderUnread, useSmartFolderStore } from "@/stores/smartFolderStore";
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
  ChevronRight,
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
import { useSyncDone } from "@/hooks/useSyncDone";

interface SidebarProps {
  collapsed: boolean;
  onAddAccount: () => void;
}

export const ALL_NAV_ITEMS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: "inbox", label: "Inbox", icon: Inbox },
  { id: "needs-you", label: "Needs You", icon: CircleAlert },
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

// Source-list row: 28px tall, inset 8px from the sidebar edge. The active mailbox is accent-filled.
const ROW_BASE = `${ROW_RESET} flex items-center h-7 w-[calc(100%-1rem)] mx-2 rounded-md text-[13px] font-normal transition-colors duration-150`;

function rowStateClasses(isOver: boolean, isActive: boolean): string {
  if (isOver) return "bg-accent/15 ring-1 ring-inset ring-accent text-text-primary";
  if (isActive) return "bg-accent text-white";
  return "bg-transparent hover:bg-sidebar-hover text-text-primary";
}

function rowLayoutClasses(collapsed: boolean): string {
  return collapsed ? "justify-center px-0" : "justify-start gap-2 px-2 text-left";
}

function iconTone(isActive: boolean): string {
  return isActive ? "text-white" : "text-text-secondary";
}

function countClasses(isActive: boolean): string {
  return `ml-auto pl-2 text-[12px] tabular-nums ${isActive ? "text-white/85" : "text-text-tertiary"}`;
}

// Footer controls are quiet 28px icon buttons; the open page tints its icon accent.
const FOOTER_BUTTON = "size-7 h-7 p-0 border-0 rounded-md flex items-center justify-center bg-transparent hover:bg-sidebar-hover transition-colors";

function footerTone(isActive: boolean): string {
  return isActive ? "text-accent" : "text-text-secondary hover:text-text-primary";
}

const SECTION_HEADER = "group/section flex items-center justify-between h-7 mt-4 pl-4 pr-2";
const SECTION_TITLE = "text-[11px] font-semibold text-text-tertiary tracking-normal";
const SECTION_ADD = "opacity-0 group-hover/section:opacity-100 focus-visible:opacity-100 transition-opacity";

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
          className={`${ROW_BASE} ${rowLayoutClasses(collapsed)} ${
            trailing ? "pr-9" : ""
          } ${rowStateClasses(isOver, isActive)}`}
        >
          {children(isOver)}
        </UiButton>,
      )}
      {trailing && (
        <div className="absolute right-3 top-1/2 -translate-y-1/2 flex">{trailing}</div>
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
          className={`${ROW_BASE} ${rowLayoutClasses(collapsed)} ${
            collapsed ? "" : "pr-8"
          } ${rowStateClasses(isOver, isActive)}`}
        >
          {collapsed ? (
            <span
              className={`size-5 rounded-[5px] flex items-center justify-center text-[11px] font-semibold shrink-0 ${iconTone(isActive)}`}
              style={label.colorBg
                ? { backgroundColor: label.colorBg, color: label.colorFg ?? "#ffffff" }
                : undefined
              }
            >
              {label.colorBg ? (
                initial
              ) : (
                <Tag className="size-4" />
              )}
            </span>
          ) : (
            <>
              {label.colorBg ? (
                <span className="size-4 flex items-center justify-center shrink-0">
                  <span
                    className={`size-2.5 rounded-full ${isActive ? "ring-1 ring-white/80" : ""}`}
                    style={{ backgroundColor: label.colorBg }}
                  />
                </span>
              ) : (
                <Tag className={`size-4 shrink-0 ${iconTone(isActive)}`} />
              )}
              <span className="flex-1 truncate">{label.name}</span>
            </>
          )}
        </UiButton>,
      )}
      {!collapsed && (
        <div className="absolute right-3 top-1/2 -translate-y-1/2 flex">
          <IconButton
            label="Edit label"
            icon={<Pencil className="size-3" />}
            size="xs"
            onClick={onEditClick}
            className={`size-5 p-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity ${isActive ? "text-white/80 hover:text-white hover:bg-white/15" : ""}`}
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
/** Shown above More; the rest of the mailboxes fold under it. */
const TOP_IDS = new Set(["inbox", "needs-you", "screener", "reply-later", "set-aside", "starred", "sent", "drafts"]);
/** Top items that only show while something is waiting in them. */
const ON_DEMAND = new Set(["needs-you", "screener"]);
const NO_COUNTS: Record<string, number> = {};

export function Sidebar({ collapsed, onAddAccount }: SidebarProps) {
  const activeLabel = useActiveLabel();
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const sidebarNavConfig = useUIStore((s) => s.sidebarNavConfig);
  const taskIncompleteCount = useTaskStore((s) => s.incompleteCount);
  const inboxViewMode = useUIStore((s) => s.inboxViewMode);
  const activeCategory = useActiveCategory();
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  // Shared smart folders count every account in the all-accounts view.
  const countAccountId = useAccountStore((s) => (s.unifiedInbox && s.accounts.length > 1 ? null : s.activeAccountId));
  const labels = useLabelStore((s) => s.labels);
  const loadLabels = useLabelStore((s) => s.loadLabels);
  const deleteLabel = useLabelStore((s) => s.deleteLabel);
  const smartFolders = useSmartFolderStore((s) => s.folders);
  const loadSmartFolders = useSmartFolderStore((s) => s.loadFolders);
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

  // Counts for the Screener and the two piles; extras changes and sync refresh them.
  const { data: heyCounts = NO_COUNTS } = useQuery({
    queryKey: queryKeys.counts.hey(),
    queryFn: async (): Promise<Record<string, number>> => {
      const [pending, piles, needsYou] = await Promise.all([getPendingSenderCount(), getPileCounts(), countNeedsYou().catch(() => 0)]);
      return { screener: pending, "reply-later": piles.reply_later, "set-aside": piles.set_aside, "needs-you": needsYou };
    },
  });

  // Mail.app-style: the mailboxes used every day stay up top, the rest fold under More.
  // Needs You and the Screener only claim a top spot while something is waiting.
  const [moreOpen, setMoreOpen] = useState(() => {
    try { return localStorage.getItem("velo.sidebar.more") === "1"; } catch { return false; }
  });
  const toggleMore = useCallback(() => {
    setMoreOpen((open) => {
      try { localStorage.setItem("velo.sidebar.more", open ? "0" : "1"); } catch { /* private window */ }
      return !open;
    });
  }, []);
  const { topItems, moreItems } = useMemo(() => {
    const top: typeof visibleNavItems = [];
    const more: typeof visibleNavItems = [];
    for (const item of visibleNavItems) {
      const waiting = !ON_DEMAND.has(item.id) || (heyCounts[item.id] ?? 0) > 0 || activeLabel === item.id;
      (TOP_IDS.has(item.id) && waiting ? top : more).push(item);
    }
    return { topItems: top, moreItems: more };
  }, [visibleNavItems, heyCounts, activeLabel]);
  const moreActive = moreItems.some((i) => i.id === activeLabel);
  const showMore = collapsed || moreOpen || moreActive;

  const { data: categoryUnread } = useQuery({
    queryKey: queryKeys.counts.categoryUnread(countAccountId),
    queryFn: async () => Object.fromEntries(await getCategoryUnreadCounts(countAccountId)) as Record<string, number>,
    enabled: inboxViewMode === "split",
  });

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
  // Counted once the folders have loaded, and again when the account scope or a folder's query changes.
  const smartFolderSig = useMemo(
    () => smartFolders.map((f) => `${f.id}\u0001${f.accountId ?? ""}\u0001${f.query}`).join("\u0002"),
    [smartFolders],
  );
  const { data: smartFolderCounts = NO_COUNTS } = useQuery({
    queryKey: queryKeys.counts.smartFolderUnread(countAccountId, smartFolderSig),
    queryFn: () => countSmartFolderUnread(useSmartFolderStore.getState().folders, countAccountId),
    enabled: activeAccountId !== null && smartFolders.length > 0,
    placeholderData: keepPreviousData,
  });

  // Reload labels once a burst of sync completions settles (counts refresh through their queries).
  useSyncDone(() => {
    if (activeAccountId) loadLabels(activeAccountId);
    useUIStore.getState().setSyncingFolder(null);
  });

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

  const renderNavItem = (item: (typeof ALL_NAV_ITEMS)[number]) => {
          const Icon = item.icon;
          const isInbox = item.id === "inbox";
          const isActive = isInbox ? (activeLabel === "inbox" && (inboxViewMode === "unified" || activeCategory === "Primary")) : activeLabel === item.id;
          return (
            <div key={item.id}>
              <DroppableNavItem
                id={item.id}
                isActive={isActive}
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
              >
                {() => (
                  <>
                    {isSyncingFolder === item.id ? (
                      <Loader2 className={`size-4 shrink-0 animate-spin ${isActive ? "text-white" : "text-accent"}`} />
                    ) : (
                      <Icon className={`size-4 shrink-0 ${iconTone(isActive)}`} />
                    )}
                    {!collapsed && (
                      <span className="flex-1 truncate">{item.label}</span>
                    )}
                    {!collapsed && (heyCounts[item.id] ?? 0) > 0 && (
                      <span className={countClasses(isActive)}>
                        {heyCounts[item.id]}
                      </span>
                    )}
                    {item.id === "tasks" && taskIncompleteCount > 0 && !collapsed && (
                      <span className={countClasses(isActive)}>
                        {taskIncompleteCount}
                      </span>
                    )}
                  </>
                )}
              </DroppableNavItem>
              {/* Category sub-items when split mode is active */}
              {isInbox && inboxViewMode === "split" && !collapsed && (
                <div className="space-y-px">
                  {CATEGORY_ITEMS.map((cat) => {
                    const CatIcon = cat.icon;
                    const isCatActive = activeLabel === "inbox" && activeCategory === cat.id;
                    return (
                      <UiButton
                        key={cat.id}
                        onClick={() => {
                          navigateToLabel("inbox", { category: cat.id });
                        }}
                        className={`${ROW_BASE} justify-start gap-2 pl-8 pr-2 text-left ${
                          isCatActive
                            ? "bg-sidebar-hover text-text-primary font-medium"
                            : "bg-transparent text-text-secondary hover:text-text-primary hover:bg-sidebar-hover"
                        }`}
                      >
                        <CatIcon className={`size-3.5 shrink-0 ${isCatActive ? "text-accent" : "text-text-tertiary"}`} />
                        <span className="flex-1 truncate">{cat.label}</span>
                        {(categoryUnread?.[cat.id] ?? 0) > 0 && (
                          <span className={countClasses(false)}>{categoryUnread![cat.id]}</span>
                        )}
                      </UiButton>
                    );
                  })}
                </div>
              )}
            </div>
          );
        };

  return (
    <aside
      className={`no-select flex flex-col shrink-0 bg-sidebar-bg text-text-primary border-r border-border-secondary transition-[width] duration-200 [transition-timing-function:var(--ease-apple)] ${
        collapsed ? "w-16" : "w-60"
      }`}
    >
      <AccountSwitcher collapsed={collapsed} onAddAccount={onAddAccount} />


      <nav className="flex-1 overflow-y-auto pt-1 pb-3 space-y-px">
        {topItems.map(renderNavItem)}
        {moreItems.length > 0 && !collapsed && (
          <div className={SECTION_HEADER}>
            <button
              type="button"
              onClick={toggleMore}
              aria-expanded={showMore}
              disabled={moreActive}
              className="flex items-center gap-1 border-0 bg-transparent p-0 text-left disabled:cursor-default"
            >
              <span className={SECTION_TITLE}>More</span>
              <ChevronRight
                className={`size-3 text-text-tertiary transition-transform duration-200 [transition-timing-function:var(--ease-apple)] ${showMore ? "rotate-90" : ""}`}
                aria-hidden="true"
              />
            </button>
          </div>
        )}
        {showMore && moreItems.map(renderNavItem)}

        {/* Smart Folders */}
        {showSmartFolders && (smartFolders.length > 0 || !collapsed) && (
          <>
            {!collapsed && (
              <div className={SECTION_HEADER}>
                <span className={SECTION_TITLE}>
                  Smart Folders
                </span>
                <IconButton
                  label="Add smart folder"
                  icon={<Plus className="size-3.5" />}
                  size="xs"
                  onClick={handleAddSmartFolder}
                  className={`size-5 p-0.5 ${SECTION_ADD}`}
                />
              </div>
            )}
            {collapsed && smartFolders.length > 0 && <div className="h-4" aria-hidden="true" />}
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
                      className={`${ROW_BASE} ${rowLayoutClasses(collapsed)} ${rowStateClasses(false, isActive)}`}
                    >
                      <Icon
                        className={`size-4 shrink-0 ${iconTone(isActive)}`}
                        style={folder.color && !isActive ? { color: folder.color } : undefined}
                      />
                      {!collapsed && (
                        <>
                          <span className="flex-1 truncate">{folder.name}</span>
                          {count > 0 && (
                            <span className={countClasses(isActive)}>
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
              <div className={SECTION_HEADER}>
                <span className={SECTION_TITLE}>
                  Labels
                </span>
                <IconButton
                  label="Add label"
                  icon={<Plus className="size-3.5" />}
                  size="xs"
                  onClick={handleAddLabel}
                  className={`size-5 p-0.5 ${SECTION_ADD}`}
                />
              </div>
            )}
            {collapsed && labels.length > 0 && <div className="h-4" aria-hidden="true" />}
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
              <div className={`grid transition-[grid-template-rows] duration-200 [transition-timing-function:var(--ease-apple)] ${labelsExpanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
                <div className="overflow-hidden space-y-px">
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
                className={`${ROW_RESET} flex items-center justify-start gap-1.5 w-full h-6 pl-4 pr-3 text-[11px] font-normal bg-transparent text-text-tertiary hover:bg-transparent hover:text-text-secondary transition-colors`}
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
      <div className={`flex gap-0.5 ${collapsed ? "flex-col items-center px-2 py-2" : "items-center px-3 py-2"}`}>
        {withTooltip(
          "Settings",
          <UiButton
            onClick={() => navigateToLabel("settings")}
            className={`${FOOTER_BUTTON} ${footerTone(activeLabel === "settings")}`}
          >
            <Settings className="size-4 shrink-0" />
          </UiButton>,
        )}
        {withTooltip(
          "Help",
          <UiButton
            onClick={() => navigateToLabel("help")}
            className={`${FOOTER_BUTTON} ${footerTone(activeLabel === "help")}`}
          >
            <HelpCircle className="size-4 shrink-0" />
          </UiButton>,
        )}
        <IconButton
          label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          icon={collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          size="sm"
          tooltipSide={collapsed ? "right" : "top"}
          onClick={toggleSidebar}
          className={collapsed ? "" : "ml-auto"}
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
    <div className="px-4 pb-2">
      {collapsed ? (
        <div className="flex justify-center">
          <span className="text-[11px] tabular-nums text-text-tertiary">{pendingOpsCount}</span>
        </div>
      ) : (
        <div className="text-[11px] text-text-tertiary">
          {pendingOpsCount} pending {pendingOpsCount === 1 ? "change" : "changes"}
        </div>
      )}
    </div>
  );
}
