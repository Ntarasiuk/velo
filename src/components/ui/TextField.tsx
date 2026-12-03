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
  sm: "h-8 px-3 py-1.5 text-sm",
  md: "h-9 px-3 py-2 text-sm",
};

export const inputClasses =
  "w-full bg-bg-tertiary rounded-md border text-text-primary outline-none placeholder:text-text-tertiary focus-visible:outline-none focus:border-accent data-disabled:opacity-50";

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
      {label && <FieldLabel className="text-sm font-normal text-text-secondary">{label}</FieldLabel>}
      <Input
        id={inputId}
        value={toText(value)}
        defaultValue={toText(defaultValue)}
        className={cx(inputClasses, SIZES[size], error ? "border-danger" : "border-border-primary", inputClassName)}
        {...rest}
      />
      {error && <FieldError className="text-xs text-danger">{error}</FieldError>}
    </Field>
  );
}
