import { useState, useEffect, useCallback, type KeyboardEvent } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { Modal } from "./Modal";
import { Button } from "./Button";
import { inputClasses } from "./TextField";

interface InputField {
  key: string;
  label: string;
  placeholder?: string;
  defaultValue?: string;
  required?: boolean;
}

interface InputDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (values: Record<string, string>) => void;
  title: string;
  fields: InputField[];
  submitLabel?: string;
}

export function InputDialog({
  isOpen,
  onClose,
  onSubmit,
  title,
  fields,
  submitLabel = "Save",
}: InputDialogProps) {
  const buildInitial = useCallback(
    () => Object.fromEntries(fields.map((f) => [f.key, f.defaultValue ?? ""])),
    [fields],
  );

  const [values, setValues] = useState<Record<string, string>>(buildInitial);

  useEffect(() => {
    if (isOpen) setValues(buildInitial());
  }, [isOpen, buildInitial]);

  const isValid = fields.every((f) => {
    const required = f.required ?? true;
    return !required || values[f.key]?.trim();
  });

  const handleSubmit = () => {
    if (!isValid) return;
    onSubmit(values);
    onClose();
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && fields.length === 1 && isValid) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} width="w-96">
      <div className="px-5 pt-3 pb-5 space-y-3" onKeyDown={handleKeyDown}>
        {fields.map((field) => (
          <Field key={field.key} className="gap-1">
            <FieldLabel className="text-[12px] font-normal text-text-secondary">{field.label}</FieldLabel>
            <Input
              type="text"
              value={values[field.key] ?? ""}
              onChange={(e) => {
                const value = e.target.value;
                setValues((prev) => ({ ...prev, [field.key]: value }));
              }}
              placeholder={field.placeholder}
              className={`${inputClasses} border-transparent h-7 px-2.5 text-[13px]`}
            />
          </Field>
        ))}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSubmit} disabled={!isValid}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
