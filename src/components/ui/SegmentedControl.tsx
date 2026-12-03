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
      className={cx("gap-0 rounded-md border-0 bg-bg-tertiary p-0.5", className)}
    >
      <SegmentedControlIndicator className="rounded border-0 bg-bg-primary shadow-sm transition-all duration-150 ease-out" />
      {options.map((option) => (
        <SegmentedControlItem
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          aria-label={option["aria-label"]}
          className="h-6 gap-1 rounded px-3 text-xs font-medium text-text-tertiary transition-colors hover:text-text-secondary data-checked:text-text-primary [&>svg]:size-3.5"
        >
          {option.label}
        </SegmentedControlItem>
      ))}
    </UiSegmentedControl>
  );
}
