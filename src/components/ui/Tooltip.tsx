import type { ReactElement, ReactNode } from "react";
import {
  Tooltip as UiTooltip,
  TooltipContent,
  TooltipTrigger,
} from "@ui-sdk/react/tooltip";

type Side = "top" | "bottom" | "left" | "right";

export interface TooltipProps {
  /** The trigger: one element that forwards props and ref, like `<Button>` or `<IconButton>`. */
  children: ReactElement;
  content: ReactNode;
  /** Display-only key hint, in Velo's notation ("e", "Ctrl+K"). Doesn't bind anything. */
  shortcut?: string;
  side?: Side;
  /** "label" names an icon-only trigger; "description" adds to a trigger that has text. Guessed when omitted. */
  type?: "label" | "description";
  delay?: number;
  disabled?: boolean;
}

export function Tooltip({
  children,
  content,
  shortcut,
  side = "bottom",
  type,
  delay = 500,
  disabled,
}: TooltipProps) {
  return (
    <UiTooltip type={type} delay={delay} disabled={disabled}>
      <TooltipTrigger render={children} />
      <TooltipContent side={side} sideOffset={6}>
        {content}
        {shortcut && (
          <kbd className="ml-1.5 font-sans opacity-60" aria-hidden="true">
            {shortcut}
          </kbd>
        )}
      </TooltipContent>
    </UiTooltip>
  );
}
