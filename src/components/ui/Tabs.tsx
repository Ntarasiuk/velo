import type { ComponentProps, ReactNode } from "react";
import {
  Tabs as UiTabs,
  TabsIndicator,
  TabsList as UiTabsList,
  TabsPanel as UiTabsPanel,
  TabsTab as UiTabsTab,
  TabsTabIcon,
  createTabsController,
} from "@ui-sdk/react/tabs";
import { cx, type WithClassName } from "./utils";

export { createTabsController };

export function Tabs({ className, ...props }: WithClassName<ComponentProps<typeof UiTabs>>) {
  return <UiTabs className={cx("min-h-0", className)} {...props} />;
}

/** Name it with `aria-label`. Draws the sliding accent underline (or side bar when vertical). */
export function TabsList({ className, children, ...props }: WithClassName<ComponentProps<typeof UiTabsList>>) {
  return (
    <UiTabsList
      className={cx(
        "relative gap-0.5 border-border-secondary data-[orientation=horizontal]:px-2 data-[orientation=vertical]:py-1",
        className,
      )}
      {...props}
    >
      {children as ReactNode}
      <TabsIndicator className="pointer-events-none absolute rounded-full bg-accent transition-all duration-200 ease-out data-[orientation=horizontal]:bottom-0 data-[orientation=horizontal]:h-0.5 data-[orientation=horizontal]:left-(--active-tab-left) data-[orientation=horizontal]:w-(--active-tab-width) data-[orientation=vertical]:end-0 data-[orientation=vertical]:w-0.5 data-[orientation=vertical]:top-(--active-tab-top) data-[orientation=vertical]:h-(--active-tab-height) not-data-visible:opacity-0" />
    </UiTabsList>
  );
}

type TabsTabProps = WithClassName<ComponentProps<typeof UiTabsTab>> & {
  icon?: ReactNode;
  /** A count badge after the label, like unread mail. Hidden when 0 or undefined. */
  count?: number;
};

export function TabsTab({ icon, count, children, className, ...props }: TabsTabProps) {
  return (
    <UiTabsTab
      className={cx(
        "h-8 gap-1.5 border-0 px-2.5 text-xs font-medium whitespace-nowrap text-text-tertiary transition-colors hover:text-text-secondary data-selected:text-accent",
        className,
      )}
      {...props}
    >
      {icon !== undefined && <TabsTabIcon className="[&>svg]:size-3.5">{icon}</TabsTabIcon>}
      {children as ReactNode}
      {count ? (
        <span className="rounded-full bg-accent/15 px-1.5 text-[0.625rem] leading-normal text-accent">{count}</span>
      ) : null}
    </UiTabsTab>
  );
}

export function TabsPanel({ className, ...props }: WithClassName<ComponentProps<typeof UiTabsPanel>>) {
  return <UiTabsPanel className={cx("pt-0 outline-none data-[orientation=vertical]:ps-0", className)} {...props} />;
}
