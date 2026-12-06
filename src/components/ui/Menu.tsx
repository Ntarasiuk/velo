import type { ComponentProps, ReactNode } from "react";
import {
  Menu,
  MenuCheckboxItem as UiMenuCheckboxItem,
  MenuContent as UiMenuContent,
  MenuContextTrigger,
  MenuGroup,
  MenuGroupLabel,
  MenuItem as UiMenuItem,
  MenuItemIcon,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem as UiMenuRadioItem,
  MenuSeparator as UiMenuSeparator,
  MenuSub,
  MenuSubContent as UiMenuSubContent,
  MenuSubTrigger as UiMenuSubTrigger,
  MenuTrigger as UiMenuTrigger,
  createMenuController,
} from "@ui-sdk/react/menu";
import { Check, ChevronRight } from "lucide-react";
import { buttonVariants } from "./Button";
import { cx, isolatePopupKeys, type WithClassName } from "./utils";

export {
  Menu,
  MenuContextTrigger,
  MenuGroup,
  MenuGroupLabel,
  MenuRadioGroup,
  MenuSub,
  createMenuController,
};
export type { MenuController, MenuProps } from "@ui-sdk/react/menu";

const TRIGGER =
  "inline-flex h-7 items-center gap-1.5 rounded-md border-0 px-2.5 text-[13px] font-medium transition-colors data-open:brightness-[0.95]";

/**
 * macOS menu surface: translucent vibrancy, 4px inset, hairline ring from the elevated shadow.
 * Shared with Select, Popover-hosted lists and the context menu.
 */
export const POPUP_SURFACE =
  "border-0 bg-(--color-bg-popup) backdrop-blur-xl backdrop-saturate-150 shadow-[var(--glass-shadow-elevated)] text-[13px] text-text-primary";

/** 24px row, 5px radius, accent highlight with white text. */
export const POPUP_ITEM =
  "group/item min-h-6 py-0 px-2 gap-2 rounded-[5px] text-[13px] leading-6 not-data-disabled:data-highlighted:bg-accent not-data-disabled:data-highlighted:text-white data-open:bg-accent data-open:text-white";

/** Without `render` it looks like a secondary Button. Pass `render={<IconButton …/>}` or `render={<Button …/>}` to use one. */
export function MenuTrigger({ className, ...props }: WithClassName<ComponentProps<typeof UiMenuTrigger>>) {
  return (
    <UiMenuTrigger
      className={props.render ? className : cx(TRIGGER, buttonVariants.secondary, className)}
      {...props}
    />
  );
}

export function MenuContent({
  className,
  sideOffset = 4,
  align = "start",
  ...props
}: WithClassName<ComponentProps<typeof UiMenuContent>>) {
  return (
    <UiMenuContent
      sideOffset={sideOffset}
      align={align}
      className={cx(POPUP_SURFACE, "rounded-lg min-w-48 p-1", className)}
      onKeyDown={isolatePopupKeys}
      {...props}
    />
  );
}

export function MenuSubContent({ className, ...props }: WithClassName<ComponentProps<typeof UiMenuSubContent>>) {
  return <UiMenuSubContent className={cx(POPUP_SURFACE, "rounded-lg min-w-44 p-1", className)} onKeyDown={isolatePopupKeys} {...props} />;
}

const ITEM = POPUP_ITEM;

/** Hairline with 4px above and below, inset to the item text. */
export function MenuSeparator({ className, ...props }: WithClassName<ComponentProps<typeof UiMenuSeparator>>) {
  return <UiMenuSeparator className={cx("mx-2 my-1 h-px bg-border-primary", className)} {...props} />;
}

function ItemIcon({ icon }: { icon: ReactNode }) {
  return (
    <MenuItemIcon className="w-4 shrink-0 [&>svg]:size-3.5">
      {icon}
    </MenuItemIcon>
  );
}

function Shortcut({ children }: { children: ReactNode }) {
  return (
    <span
      className="ml-auto pl-6 shrink-0 text-[12px] tabular-nums tracking-wide text-text-tertiary group-data-highlighted/item:text-white/70"
      aria-hidden="true"
    >
      {children}
    </span>
  );
}

type MenuItemProps = Omit<WithClassName<ComponentProps<typeof UiMenuItem>>, "shortcut"> & {
  /** A leading icon. Pass `null` to keep the icon column empty so the text lines up with siblings. */
  icon?: ReactNode;
  /** Display-only key hint in Velo's notation ("e", "Ctrl+Enter"). Doesn't bind anything. */
  shortcut?: string;
};

export function MenuItem({ icon, shortcut, children, className, label, ...props }: MenuItemProps) {
  return (
    <UiMenuItem
      className={cx(ITEM, className)}
      label={label ?? (typeof children === "string" ? children : undefined)}
      {...props}
    >
      {icon !== undefined && <ItemIcon icon={icon} />}
      <span className="flex-1 truncate">{children as ReactNode}</span>
      {shortcut && <Shortcut>{shortcut}</Shortcut>}
    </UiMenuItem>
  );
}

const INDICATOR = "inline-flex w-4 justify-center [&>svg]:size-3 text-text-primary group-data-highlighted/item:text-white";

export function MenuCheckboxItem({ children, className, ...props }: WithClassName<ComponentProps<typeof UiMenuCheckboxItem>>) {
  return (
    <UiMenuCheckboxItem className={cx(ITEM, className)} {...props}>
      <MenuItemIndicator keepMounted className={INDICATOR}>
        <Check aria-hidden="true" />
      </MenuItemIndicator>
      <span className="flex-1 truncate">{children as ReactNode}</span>
    </UiMenuCheckboxItem>
  );
}

export function MenuRadioItem({ children, className, ...props }: WithClassName<ComponentProps<typeof UiMenuRadioItem>>) {
  return (
    <UiMenuRadioItem className={cx(ITEM, className)} {...props}>
      <MenuItemIndicator keepMounted className={INDICATOR}>
        <Check aria-hidden="true" />
      </MenuItemIndicator>
      <span className="flex-1 truncate">{children as ReactNode}</span>
    </UiMenuRadioItem>
  );
}

type MenuSubTriggerProps = WithClassName<ComponentProps<typeof UiMenuSubTrigger>> & { icon?: ReactNode };

export function MenuSubTrigger({ icon, children, className, ...props }: MenuSubTriggerProps) {
  return (
    <UiMenuSubTrigger className={cx(ITEM, "text-text-primary", className)} {...props}>
      {icon !== undefined && <ItemIcon icon={icon} />}
      <span className="flex-1 truncate">{children as ReactNode}</span>
      <ChevronRight
        className="size-3 shrink-0 text-text-tertiary group-data-highlighted/item:text-white group-data-open/item:text-white"
        aria-hidden="true"
      />
    </UiMenuSubTrigger>
  );
}
