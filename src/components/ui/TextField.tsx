import type { InputHTMLAttributes, Ref } from "react";
import { Field, FieldError, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { cx, toText } from "./utils";

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  label?: string;
  size?: "sm" | "md";
  error?: string;
  /** Classes for the input itself; `className` goes on the wrapper. */
  inputClassName?: string;
  ref?: Ref<HTMLInputElement>;
}

const SIZES = {
  sm: "h-7 px-2.5 py-1.5 text-[13px]",
  md: "h-8 px-3 py-2 text-[13px]",
};

/** Filled, borderless macOS field; a soft accent ring on focus. A border class only shows for errors. */
export const inputClasses =
  "w-full bg-bg-tertiary rounded-md border text-text-primary outline-none placeholder:text-text-tertiary transition-shadow duration-150 ease-out focus-visible:outline-none focus:ring-2 focus:ring-accent/40 data-disabled:opacity-50";

export function TextField({
  label,
  size = "sm",
  error,
  className,
  inputClassName,
  id,
  value,
  defaultValue,
  ...rest
}: TextFieldProps) {
  const inputId = id ?? (label ? label.toLowerCase().replace(/\s+/g, "-") : undefined);

  return (
    <Field className={cx("gap-1.5", className)} invalid={error ? true : undefined}>
      {label && <FieldLabel className="text-[12px] font-normal text-text-secondary">{label}</FieldLabel>}
      <Input
        id={inputId}
        value={toText(value)}
        defaultValue={toText(defaultValue)}
        className={cx(inputClasses, SIZES[size], error ? "border-danger focus:ring-danger/30" : "border-transparent", inputClassName)}
        {...rest}
      />
      {error && <FieldError className="text-xs text-danger">{error}</FieldError>}
    </Field>
  );
}
