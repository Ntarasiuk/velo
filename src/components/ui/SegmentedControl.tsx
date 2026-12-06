import { useCallback, type ReactNode } from "react";
import {
  SegmentedControl as UiSegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { cx } from "./utils";

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: ReactNode;
  /** Required when `label` isn't text, like an icon. */
  "aria-label"?: string;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentedOption<T>[];
  value?: T | null;
  defaultValue?: T | null;
  onValueChange?: (value: T) => void;
  /** Required: the group has no visible label. */
  "aria-label": string;
  disabled?: boolean;
  name?: string;
  className?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  defaultValue,
  onValueChange,
  "aria-label": ariaLabel,
  disabled,
  name,
  className,
}: SegmentedControlProps<T>) {
  const handleValueChange = useCallback(
    (next: string | null) => {
      if (next != null) onValueChange?.(next as T);
    },
    [onValueChange],
  );

  return (
    <UiSegmentedControl
      aria-label={ariaLabel}
      value={value}
      defaultValue={defaultValue}
      onValueChange={handleValueChange}
      disabled={disabled}
      name={name}
      className={cx("gap-0 rounded-[7px] border-0 bg-black/[0.06] p-[2px] dark:bg-white/[0.08]", className)}
    >
      <SegmentedControlIndicator className="rounded-[5px] border-0 bg-white shadow-[0_0.5px_1px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.06)] dark:bg-white/20 dark:shadow-[0_0.5px_1px_rgb(0_0_0/0.3)] transition-all duration-200 [transition-timing-function:var(--ease-apple)]" />
      {options.map((option) => (
        <SegmentedControlItem
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          aria-label={option["aria-label"]}
          className="h-6 gap-1 rounded-[5px] px-3 text-[12px] font-medium text-text-secondary transition-colors duration-150 hover:text-text-primary data-checked:text-text-primary [&>svg]:size-3.5"
        >
          {option.label}
        </SegmentedControlItem>
      ))}
    </UiSegmentedControl>
  );
}
