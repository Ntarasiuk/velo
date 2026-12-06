import type { ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from "react";
import { Button as UiButton } from "@ui-sdk/react/button";
import { cx } from "./utils";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "xs" | "sm" | "md";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  iconOnly?: boolean;
  children?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
  /** Return a Promise to keep the button pending (aria-busy, presses ignored) until it settles. */
  onClick?: (event: MouseEvent<HTMLButtonElement>) => unknown;
}

const BASE =
  "inline-flex items-center justify-center shrink-0 font-medium tracking-[-0.003em] rounded-md border-0 select-none transition-[background-color,color,box-shadow,filter] duration-150 ease-out data-disabled:opacity-40 data-disabled:cursor-default";

/** Accent fill with a hairline top highlight, like an AppKit default button. */
const FILLED = "shadow-[inset_0_0.5px_0_rgb(255_255_255/0.28),0_0.5px_1px_rgb(0_0_0/0.12)] active:brightness-95";

export const buttonVariants: Record<ButtonVariant, string> = {
  primary: `text-white bg-accent hover:bg-accent-hover ${FILLED}`,
  secondary: "text-text-primary bg-bg-tertiary hover:brightness-[0.97] active:brightness-[0.93] dark:hover:brightness-110",
  ghost: "text-text-tertiary bg-transparent hover:text-text-primary hover:bg-bg-hover active:bg-bg-hover",
  danger: `text-white bg-danger hover:bg-red-600 ${FILLED}`,
};

const TEXT_SIZES: Record<ButtonSize, string> = {
  xs: "h-6 px-2 py-1 text-[12px] gap-1",
  sm: "h-7 px-3 py-1 text-[13px] gap-1.5",
  md: "h-8 px-4 py-1.5 text-sm gap-2",
};

export const iconButtonSizes: Record<ButtonSize, string> = {
  xs: "size-6 p-1",
  sm: "size-7 p-1.5",
  md: "size-8 p-2",
};

export function Button({
  variant = "secondary",
  size = "sm",
  icon,
  iconOnly = false,
  children,
  className,
  onClick,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <UiButton
      className={cx(BASE, buttonVariants[variant], (iconOnly ? iconButtonSizes : TEXT_SIZES)[size], className)}
      type={type}
      onClick={onClick as ((event: MouseEvent<HTMLElement>) => unknown) | undefined}
      {...rest}
    >
      {icon && (
        <span className="inline-flex shrink-0" aria-hidden="true">
          {icon}
        </span>
      )}
      {children}
    </UiButton>
  );
}
