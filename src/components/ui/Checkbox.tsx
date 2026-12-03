import { useCallback, type ReactNode } from "react";
import { Checkbox as UiCheckbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Check, Minus } from "lucide-react";
import { cx } from "./utils";

export interface CheckboxProps {
  checked?: boolean;
  defaultChecked?: boolean;
  /** Shows a dash; a press then reports `true`. */
  indeterminate?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** Visible text beside the box. Without it, pass `aria-label`. */
  label?: ReactNode;
  "aria-label"?: string;
  disabled?: boolean;
  name?: string;
  value?: string;
  /** Classes on the outer element (the label when `label` is set). */
  className?: string;
}

export function Checkbox({
  checked,
  defaultChecked,
  indeterminate,
  onCheckedChange,
  label,
  "aria-label": ariaLabel,
  disabled,
  name,
  value,
  className,
}: CheckboxProps) {
  const handleChange = useCallback(
    (next: boolean | "indeterminate") => onCheckedChange?.(next === true),
    [onCheckedChange],
  );

  const control = (
    <UiCheckbox
      checked={indeterminate ? "indeterminate" : checked}
      defaultChecked={defaultChecked}
      onCheckedChange={handleChange}
      disabled={disabled}
      name={name}
      value={value}
      aria-label={ariaLabel}
      className={cx(
        "size-3.5 rounded-[0.25rem] border border-text-tertiary bg-bg-primary text-(--ui-primary-foreground) transition-colors data-checked:border-accent data-checked:bg-accent data-indeterminate:border-accent data-indeterminate:bg-accent",
        !label && className,
      )}
    >
      <CheckboxIndicator className="flex">
        {indeterminate ? (
          <Minus className="size-2.5" strokeWidth={3} aria-hidden="true" />
        ) : (
          <Check className="size-2.5" strokeWidth={3} aria-hidden="true" />
        )}
      </CheckboxIndicator>
    </UiCheckbox>
  );

  if (!label) return control;
  return (
    <label className={cx("inline-flex items-center gap-1.5 text-xs text-text-secondary", className)}>
      {control}
      {label}
    </label>
  );
}
