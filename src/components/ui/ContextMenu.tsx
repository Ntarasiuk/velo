import { useCallback, useEffect, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  createMenuController,
} from "./Menu";

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: LucideIcon;
  shortcut?: string;
  disabled?: boolean;
  danger?: boolean;
  checked?: boolean;
  separator?: boolean;
  children?: ContextMenuItem[];
  action?: () => void;
}

interface ContextMenuProps {
  items: ContextMenuItem[];
  position: { x: number; y: number };
  onClose: () => void;
}

function renderItems(items: ContextMenuItem[], nested: boolean) {
  const reserveIcon = items.some((item) => item.icon || item.checked != null);
  return items.map((item) => {
    if (item.separator) return <MenuSeparator key={item.id} />;

    const Icon = item.icon;
    const icon = Icon ? <Icon aria-hidden="true" /> : reserveIcon ? null : undefined;

    if (item.children) {
      return (
        <MenuSub key={item.id}>
          <MenuSubTrigger icon={icon} disabled={item.disabled}>
            {item.label}
          </MenuSubTrigger>
          <MenuSubContent>{renderItems(item.children, true)}</MenuSubContent>
        </MenuSub>
      );
    }

    if (item.checked != null) {
      return (
        <MenuCheckboxItem
          key={item.id}
          value={item.id}
          checked={item.checked}
          disabled={item.disabled}
          // Labels in a submenu toggle in place so several can be applied in one visit.
          closeOnSelect={!nested}
          onCheckedChange={() => {
            item.action?.();
          }}
        >
          {item.label}
        </MenuCheckboxItem>
      );
    }

    return (
      <MenuItem
        key={item.id}
        value={item.id}
        icon={icon}
        shortcut={nested ? undefined : item.shortcut}
        disabled={item.disabled}
        destructive={item.danger}
        className={item.danger ? "text-danger" : undefined}
        // Not returned: a Promise would hold the menu open as pending until the action settles.
        onSelect={() => {
          item.action?.();
        }}
      >
        {item.label}
      </MenuItem>
    );
  });
}

export function ContextMenu({ items, position, onClose }: ContextMenuProps) {
  const [menu] = useState(() => createMenuController());

  // Reopens when the store moves an open menu to a new right-click position.
  useEffect(() => {
    if (!menu.isOpen()) void menu.open({ focus: "popup" });
  }, [menu, position]);

  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (!open) onClose();
    },
    [onClose],
  );

  return (
    <Menu controller={menu} onOpenChange={handleOpenChange} modal={false}>
      <MenuContent anchor={position} collisionPadding={4}>
        {renderItems(items, false)}
      </MenuContent>
    </Menu>
  );
}
