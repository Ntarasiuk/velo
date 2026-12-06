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
  /** sm 30×18 for list rows, md 38×22 for settings rows. */
  size?: "sm" | "md";
  disabled?: boolean;
  name?: string;
  /** Classes on the outer element (the label when `label` is set). */
  className?: string;
}

const TRACK = {
  sm: "w-[30px] h-[18px]",
  md: "w-[38px] h-[22px]",
};

const THUMB = {
  sm: "size-[14px] data-checked:translate-x-[12px]",
  md: "size-[18px] data-checked:translate-x-[16px]",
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
        "relative shrink-0 rounded-full border-0 p-0.5 bg-text-tertiary/30 transition-colors duration-200 ease-out data-checked:bg-accent data-disabled:opacity-40 data-disabled:cursor-default",
        TRACK[size],
        !label && className,
      )}
    >
      <SwitchThumb
        className={cx("m-0 rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.18),0_0_0_0.5px_rgb(0_0_0/0.06)] transition-transform duration-200 [transition-timing-function:var(--ease-apple)] data-checked:m-0", THUMB[size])}
      />
    </UiSwitch>
  );

  if (!label) return control;
  return (
    <label className={cx("inline-flex items-center gap-2 text-[13px] text-text-primary", className)}>
      {control}
      {label}
    </label>
  );
}
