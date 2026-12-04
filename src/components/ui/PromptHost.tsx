import { useMemo } from "react";
import { InputDialog } from "./InputDialog";
import { usePromptStore } from "@/stores/promptStore";

/** Renders the prompt opened with `promptText`. Mounted once in App. */
export function PromptHost() {
  const request = usePromptStore((s) => s.request);
  const close = usePromptStore((s) => s.close);
  const fields = useMemo(
    () =>
      request
        ? [{
            key: "value",
            label: request.label,
            defaultValue: request.defaultValue,
            placeholder: request.placeholder,
            required: !request.allowEmpty,
          }]
        : [],
    [request],
  );
  if (!request) return null;
  return (
    <InputDialog
      isOpen
      onClose={close}
      onSubmit={(values) => request.onSubmit(values["value"] ?? "")}
      title={request.title}
      fields={fields}
      submitLabel={request.submitLabel}
    />
  );
}
