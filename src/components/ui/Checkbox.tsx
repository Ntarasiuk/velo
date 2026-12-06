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
        "size-3.5 rounded-[4px] border-0 bg-bg-primary text-white shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-text-tertiary)_55%,transparent)] transition-colors duration-150 ease-out data-checked:bg-accent data-checked:shadow-[inset_0_0.5px_0_rgb(255_255_255/0.25)] data-indeterminate:bg-accent data-indeterminate:shadow-[inset_0_0.5px_0_rgb(255_255_255/0.25)] data-disabled:opacity-40",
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
    <label className={cx("inline-flex items-center gap-2 text-[13px] text-text-primary", className)}>
      {control}
      {label}
    </label>
  );
}
