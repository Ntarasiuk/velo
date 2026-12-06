import type { ComponentProps } from "react";
import {
  Popover,
  PopoverClose,
  PopoverContent as UiPopoverContent,
  PopoverDescription as UiPopoverDescription,
  PopoverTitle as UiPopoverTitle,
  PopoverTrigger as UiPopoverTrigger,
  createPopoverController,
} from "@ui-sdk/react/popover";
import { buttonVariants } from "./Button";
import { POPUP_SURFACE } from "./Menu";
import { cx, isolatePopupKeys, type WithClassName } from "./utils";

export { Popover, PopoverClose, createPopoverController };

const TRIGGER =
  "inline-flex h-7 items-center gap-1.5 rounded-md border-0 px-2.5 text-[13px] font-medium transition-colors data-open:brightness-[0.95]";

/** Without `render` it looks like a secondary Button. Pass `render={<IconButton …/>}` or `render={<Button …/>}` to use one. */
export function PopoverTrigger({ className, ...props }: WithClassName<ComponentProps<typeof UiPopoverTrigger>>) {
  return (
    <UiPopoverTrigger
      className={props.render ? className : cx(TRIGGER, buttonVariants.secondary, className)}
      {...props}
    />
  );
}

/** Glass panel, 13px text, 12px padding. Name it with a PopoverTitle or an aria-label. */
export function PopoverContent({
  className,
  sideOffset = 6,
  ...props
}: WithClassName<ComponentProps<typeof UiPopoverContent>>) {
  return (
    <UiPopoverContent
      sideOffset={sideOffset}
      className={cx(POPUP_SURFACE, "rounded-xl p-3 gap-2 max-w-80", className)}
      onKeyDown={isolatePopupKeys}
      {...props}
    />
  );
}

export function PopoverTitle({ className, ...props }: WithClassName<ComponentProps<typeof UiPopoverTitle>>) {
  return <UiPopoverTitle className={cx("text-[13px] font-semibold text-text-primary", className)} {...props} />;
}

export function PopoverDescription({ className, ...props }: WithClassName<ComponentProps<typeof UiPopoverDescription>>) {
  return <UiPopoverDescription className={cx("text-[12px] text-text-secondary", className)} {...props} />;
}
