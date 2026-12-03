import { useCallback, type ReactNode } from "react";
import { Switch as UiSwitch, SwitchThumb } from "@ui-sdk/react/switch";
import { cx } from "./utils";

export interface SwitchProps {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** Visible text beside the switch. Without it, pass `aria-label`. */
  label?: ReactNode;
  "aria-label"?: string;
  /** sm 32×16 for list rows, md 40×20 for settings rows. */
  size?: "sm" | "md";
  disabled?: boolean;
  name?: string;
  /** Classes on the outer element (the label when `label` is set). */
  className?: string;
}

const TRACK = {
  sm: "w-8 h-4",
  md: "w-10 h-5",
};

const THUMB = {
  sm: "size-3 data-checked:translate-x-4",
  md: "size-4 data-checked:translate-x-5",
};

export function Switch({
  checked,
  defaultChecked,
  onCheckedChange,
  label,
  "aria-label": ariaLabel,
  size = "sm",
  disabled,
  name,
  className,
}: SwitchProps) {
  const handleChange = useCallback((next: boolean) => onCheckedChange?.(next), [onCheckedChange]);

  const control = (
    <UiSwitch
      checked={checked}
      defaultChecked={defaultChecked}
      onCheckedChange={handleChange}
      disabled={disabled}
      name={name}
      aria-label={ariaLabel}
      className={cx(
        "relative shrink-0 rounded-full border-0 p-0.5 bg-bg-tertiary transition-colors data-checked:bg-accent",
        TRACK[size],
        !label && className,
      )}
    >
      <SwitchThumb
        className={cx("m-0 rounded-full bg-white shadow transition-transform data-checked:m-0", THUMB[size])}
      />
    </UiSwitch>
  );

  if (!label) return control;
  return (
    <label className={cx("inline-flex items-center gap-2 text-xs text-text-secondary", className)}>
      {control}
      {label}
    </label>
  );
}
