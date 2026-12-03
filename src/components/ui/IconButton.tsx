import type { ReactNode } from "react";
import { Button, type ButtonProps } from "./Button";
import { Tooltip } from "./Tooltip";

export interface IconButtonProps extends Omit<ButtonProps, "icon" | "iconOnly" | "children" | "title"> {
  /** Accessible name, also shown as the tooltip. Required: the button has no visible text. */
  label: string;
  icon: ReactNode;
  /** Display-only key hint in the tooltip, like "e". */
  shortcut?: string;
  /** Set false to name the button with aria-label and show no tooltip. */
  tooltip?: boolean;
  tooltipSide?: "top" | "bottom" | "left" | "right";
}

export function IconButton({
  label,
  icon,
  shortcut,
  tooltip = true,
  tooltipSide,
  variant = "ghost",
  ...rest
}: IconButtonProps) {
  if (!tooltip) {
    return <Button {...rest} variant={variant} iconOnly icon={icon} aria-label={label} />;
  }
  return (
    <Tooltip content={label} shortcut={shortcut} side={tooltipSide} type="label">
      <Button {...rest} variant={variant} iconOnly icon={icon} />
    </Tooltip>
  );
}
