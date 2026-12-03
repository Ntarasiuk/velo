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
  "inline-flex items-center justify-center shrink-0 font-medium rounded-md border-0 transition-colors data-disabled:opacity-50 data-disabled:cursor-not-allowed";

export const buttonVariants: Record<ButtonVariant, string> = {
  primary: "text-white bg-accent hover:bg-accent-hover",
  secondary: "text-text-secondary bg-transparent hover:text-text-primary hover:bg-bg-hover",
  ghost: "text-text-tertiary bg-transparent hover:text-text-primary hover:bg-bg-hover",
  danger: "text-white bg-danger hover:bg-red-700",
};

const TEXT_SIZES: Record<ButtonSize, string> = {
  xs: "h-6 px-2 py-1 text-xs gap-1",
  sm: "h-7 px-3 py-1.5 text-xs gap-1.5",
  md: "h-8 px-4 py-2 text-sm gap-2",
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
