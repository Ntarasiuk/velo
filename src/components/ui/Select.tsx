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
import { POPUP_ITEM, POPUP_SURFACE } from "./Menu";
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
  sm: "h-7 pl-2.5 pr-2 text-[13px]",
  md: "h-8 pl-3 pr-2.5 text-[13px]",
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
      {label && <SelectLabel className="text-[12px] font-normal text-text-secondary">{label}</SelectLabel>}
      <SelectTrigger
        aria-label={ariaLabel}
        onKeyDown={isolatePopupKeys}
        className={cx(
          "min-w-0 gap-2 rounded-md border-0 bg-bg-tertiary text-text-primary transition-[filter,box-shadow] duration-150 ease-out hover:brightness-[0.97] dark:hover:brightness-110 data-open:ring-2 data-open:ring-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
          TRIGGER_SIZES[size],
          className,
        )}
      >
        <SelectValue className="truncate" />
        <ChevronDown className="size-3 shrink-0 text-text-secondary" strokeWidth={2.5} aria-hidden="true" />
      </SelectTrigger>
      <SelectContent className={cx(POPUP_SURFACE, "rounded-lg p-1 max-h-72")} sideOffset={4} onKeyDown={isolatePopupKeys}>
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            disabled={option.disabled}
            className={POPUP_ITEM}
          >
            <span className="flex-1 truncate">{option.label}</span>
            <SelectItemIndicator className="text-text-primary group-data-highlighted/item:text-white">
              <Check className="size-3.5" aria-hidden="true" />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </UiSelect>
  );

  return label ? <div className="flex flex-col gap-1.5">{select}</div> : select;
}
