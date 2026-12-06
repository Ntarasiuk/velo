import { useState, useCallback, useRef, useEffect } from "react";
import { X } from "lucide-react";
import { Input } from "@ui-sdk/react/input";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { useLabelStore, type Label } from "@/stores/labelStore";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { TextField } from "@/components/ui/TextField";
import { cx } from "@/components/ui/utils";

// Gmail's predefined label colors (background, text)
export const GMAIL_LABEL_COLORS: { bg: string; fg: string }[] = [
  { bg: "#000000", fg: "#ffffff" },
  { bg: "#434343", fg: "#ffffff" },
  { bg: "#666666", fg: "#ffffff" },
  { bg: "#999999", fg: "#ffffff" },
  { bg: "#cccccc", fg: "#000000" },
  { bg: "#efefef", fg: "#000000" },
  { bg: "#f691b2", fg: "#000000" },
  { bg: "#fb4c2f", fg: "#ffffff" },
  { bg: "#ffd6a2", fg: "#000000" },
  { bg: "#fce8b3", fg: "#000000" },
  { bg: "#fbe983", fg: "#000000" },
  { bg: "#b9e4d0", fg: "#000000" },
  { bg: "#68dfa9", fg: "#000000" },
  { bg: "#16a765", fg: "#ffffff" },
  { bg: "#43d692", fg: "#000000" },
  { bg: "#98d7e4", fg: "#000000" },
  { bg: "#a4c2f4", fg: "#000000" },
  { bg: "#4a86e8", fg: "#ffffff" },
  { bg: "#6d9eeb", fg: "#000000" },
  { bg: "#b694e8", fg: "#000000" },
  { bg: "#cd74e6", fg: "#ffffff" },
  { bg: "#a479e2", fg: "#ffffff" },
  { bg: "#f7a7c0", fg: "#000000" },
  { bg: "#cc3a21", fg: "#ffffff" },
];

interface LabelFormProps {
  accountId: string;
  label?: Label | null;
  onDone: () => void;
  variant?: "settings" | "sidebar";
}

export function LabelForm({ accountId, label, onDone, variant = "settings" }: LabelFormProps) {
  const createLabel = useLabelStore((s) => s.createLabel);
  const updateLabel = useLabelStore((s) => s.updateLabel);
  const [name, setName] = useState(label?.name ?? "");
  const [selectedColor, setSelectedColor] = useState<{ bg: string; fg: string } | null>(
    label?.colorBg ? { bg: label.colorBg, fg: label.colorFg ?? "#000000" } : null,
  );
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSave = useCallback(async () => {
    if (!name.trim() || isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      const color = selectedColor
        ? { textColor: selectedColor.fg, backgroundColor: selectedColor.bg }
        : undefined;

      if (label) {
        await updateLabel(accountId, label.id, {
          name: name.trim(),
          color: color ?? null,
        });
      } else {
        await createLabel(accountId, name.trim(), color);
      }
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save label");
    } finally {
      setIsSaving(false);
    }
  }, [accountId, name, selectedColor, label, isSaving, updateLabel, createLabel, onDone]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === "Enter" && name.trim() && !isSaving) {
      handleSave();
    } else if (e.key === "Escape") {
      onDone();
    }
  }, [handleSave, onDone, name, isSaving]);

  const handleColorChange = useCallback((value: string | null) => {
    setSelectedColor(GMAIL_LABEL_COLORS.find((c) => c.bg === value) ?? null);
  }, []);

  const dismissError = useCallback(() => setError(null), []);

  const isSidebar = variant === "sidebar";
  const swatchSize = isSidebar ? "size-4" : "size-5";
  const swatchBase = `${swatchSize} m-0 rounded-full border-2 transition-colors data-checked:border-accent data-checked:ring-1 data-checked:ring-accent`;

  return (
    <div
      className={
        isSidebar
          ? "mx-2 px-2 py-2 space-y-2"
          : "border border-border-primary rounded-md p-3 space-y-3"
      }
      onKeyDown={handleKeyDown}
    >
      {error && (
        <div className="flex items-center gap-2 px-2 py-1 bg-danger/10 text-danger text-xs rounded">
          <span className="flex-1 truncate">{error}</span>
          <IconButton
            label="Dismiss error"
            tooltip={false}
            size="xs"
            icon={<X className="size-2.5" />}
            onClick={dismissError}
            className="size-4 p-0"
          />
        </div>
      )}

      {isSidebar ? (
        <Input
          ref={inputRef}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Label name"
          aria-label="Label name"
          className="w-full h-7 px-2 bg-bg-primary border-0 rounded-md text-[13px] text-text-primary placeholder:text-text-tertiary outline-none shadow-[0_0_0_0.5px_var(--color-border-primary)] focus:ring-2 focus:ring-accent/40"
        />
      ) : (
        <TextField
          ref={inputRef}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Label name"
          aria-label="Label name"
        />
      )}

      <RadioGroup
        aria-label="Label color"
        value={selectedColor?.bg ?? "none"}
        onValueChange={handleColorChange}
        className={cx("flex-row flex-wrap", isSidebar ? "gap-1" : "gap-1.5")}
      >
        <Radio
          value="none"
          aria-label="No color"
          className={cx(swatchBase, "bg-transparent border-border-primary hover:border-text-tertiary")}
        >
          <X className={cx(isSidebar ? "size-2" : "size-2.5", "text-text-tertiary")} aria-hidden="true" />
        </Radio>
        {GMAIL_LABEL_COLORS.map((color) => (
          <Radio
            key={color.bg}
            value={color.bg}
            aria-label={color.bg}
            className={cx(swatchBase, "border-transparent hover:border-text-tertiary")}
            style={{ backgroundColor: color.bg }}
          />
        ))}
      </RadioGroup>

      <div className="flex items-center gap-2">
        <Button
          variant="primary"
          size={isSidebar ? "xs" : "sm"}
          onClick={handleSave}
          disabled={!name.trim() || isSaving}
        >
          {isSaving ? "Saving..." : label ? "Update" : "Save"}
        </Button>
        <Button variant="secondary" size={isSidebar ? "xs" : "sm"} onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
