import { useCallback } from "react";
import {
  Select as UiSelect,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Check, ChevronDown } from "lucide-react";
import { cx, isolatePopupKeys } from "./utils";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SelectProps<T extends string = string> {
  options: readonly SelectOption<T>[];
  value?: T | null;
  defaultValue?: T | null;
  onValueChange?: (value: T) => void;
  /** Visible label above the trigger. Without it, pass `aria-label`. */
  label?: string;
  "aria-label"?: string;
  placeholder?: string;
  size?: "sm" | "md";
  disabled?: boolean;
  name?: string;
  /** Classes on the trigger, for width (`w-48`, `w-full`). */
  className?: string;
}

const TRIGGER_SIZES = {
  sm: "h-7 px-2.5 text-xs",
  md: "h-8 px-3 text-sm",
};

export function Select<T extends string = string>({
  options,
  value,
  defaultValue,
  onValueChange,
  label,
  "aria-label": ariaLabel,
  placeholder,
  size = "sm",
  disabled,
  name,
  className,
}: SelectProps<T>) {
  const handleValueChange = useCallback(
    (next: unknown) => {
      if (next != null) onValueChange?.(next as T);
    },
    [onValueChange],
  );

  const select = (
    <UiSelect
      items={options as SelectOption<T>[]}
      value={value}
      defaultValue={defaultValue}
      onValueChange={handleValueChange}
      placeholder={placeholder}
      disabled={disabled}
      name={name}
    >
      {label && <SelectLabel className="text-sm font-normal text-text-secondary">{label}</SelectLabel>}
      <SelectTrigger
        aria-label={ariaLabel}
        onKeyDown={isolatePopupKeys}
        className={cx(
          "min-w-0 gap-2 rounded-md border border-border-primary bg-bg-tertiary text-text-primary transition-colors hover:border-text-tertiary data-open:border-accent focus-visible:border-accent",
          TRIGGER_SIZES[size],
          className,
        )}
      >
        <SelectValue className="truncate" />
        <ChevronDown className="size-3.5 shrink-0 text-text-tertiary" aria-hidden="true" />
      </SelectTrigger>
      <SelectContent className="py-1 max-h-72" sideOffset={4} onKeyDown={isolatePopupKeys}>
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            disabled={option.disabled}
            className={cx("gap-2", size === "md" ? "text-sm" : "text-xs")}
          >
            <span className="flex-1 truncate">{option.label}</span>
            <SelectItemIndicator className="text-accent">
              <Check className="size-3.5" aria-hidden="true" />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </UiSelect>
  );

  return label ? <div className="flex flex-col gap-1.5">{select}</div> : select;
}
