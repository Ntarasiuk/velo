import type { Ref, TextareaHTMLAttributes } from "react";
import { Field, FieldError, FieldLabel } from "@ui-sdk/react/field";
import { Textarea as UiTextarea } from "@ui-sdk/react/textarea";
import { inputClasses } from "./TextField";
import { cx, toText } from "./utils";

export interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onSubmit"> {
  label?: string;
  error?: string;
  /** Grows with its text between min-h and max-h (set max-h-* in textareaClassName). */
  autoResize?: boolean;
  /** Classes for the textarea itself; `className` goes on the wrapper. */
  textareaClassName?: string;
  /** Runs on `submitShortcut` ("enter" or "mod+enter"); without it the shortcut submits the enclosing form. */
  onSubmit?: (value: string) => void;
  submitShortcut?: "enter" | "mod+enter";
  /** Monospace text, for HTML/code editing. */
  mono?: boolean;
  ref?: Ref<HTMLTextAreaElement>;
}

export function Textarea({
  label,
  error,
  className,
  textareaClassName,
  mono,
  autoResize,
  rows = 3,
  value,
  defaultValue,
  ...rest
}: TextareaProps) {
  return (
    <Field className={cx("gap-1.5", className)} invalid={error ? true : undefined}>
      {label && <FieldLabel className="text-[12px] font-normal text-text-secondary">{label}</FieldLabel>}
      <UiTextarea
        rows={rows}
        value={toText(value)}
        defaultValue={toText(defaultValue)}
        autoResize={autoResize}
        className={cx(
          inputClasses,
          "min-h-16 px-2.5 py-1.5 text-[13px] leading-[1.45] resize-y",
          mono && "font-mono text-xs",
          error ? "border-danger" : "border-transparent",
          textareaClassName,
        )}
        {...rest}
      />
      {error && <FieldError className="text-xs text-danger">{error}</FieldError>}
    </Field>
  );
}
