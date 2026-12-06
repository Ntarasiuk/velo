import { useState } from "react";
import { Button as UiButton } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { inputClasses } from "./TextField";

interface Preset {
  label: string;
  /** Unix timestamp in seconds */
  timestamp: number;
  /** Optional custom detail string; if omitted, a default date format is used */
  detail?: string;
}

interface DateTimePickerDialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  presets: Preset[];
  /** Called with a Unix timestamp in seconds */
  onSelect: (timestamp: number) => void;
  submitLabel: string;
  zIndex?: string;
}

const DATE_INPUT = `${inputClasses} border-transparent h-7 px-2 text-[13px]`;

export function DateTimePickerDialog({
  isOpen,
  onClose,
  title,
  presets,
  onSelect,
  submitLabel,
  zIndex,
}: DateTimePickerDialogProps) {
  const [customDate, setCustomDate] = useState("");
  const [customTime, setCustomTime] = useState("09:00");

  const handleCustomSubmit = () => {
    if (!customDate) return;
    const dt = new Date(`${customDate}T${customTime}`);
    onSelect(Math.floor(dt.getTime() / 1000));
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} zIndex={zIndex} initialFocus="content">
      <div className="px-2 pt-1 pb-2">
        {presets.map((preset) => (
          <UiButton
            key={preset.label}
            onClick={() => onSelect(preset.timestamp)}
            className="flex w-full h-8 items-center justify-between rounded-md border-0 bg-transparent px-3 text-left text-[13px] font-normal text-text-primary transition-colors duration-150 hover:bg-bg-hover"
          >
            <span>{preset.label}</span>
            <span className="text-[12px] tabular-nums text-text-tertiary">
              {preset.detail ??
                new Date(preset.timestamp * 1000).toLocaleDateString(undefined, {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                })}
            </span>
          </UiButton>
        ))}
      </div>

      <div className="mx-5 border-t border-border-secondary" />
      <div className="px-5 pt-3 pb-5 space-y-2">
        <div className="text-[11px] font-semibold text-text-tertiary">Custom date & time</div>
        <div className="flex gap-2">
          <Input
            type="date"
            aria-label="Date"
            value={customDate}
            onChange={(e) => setCustomDate(e.target.value)}
            className={`${DATE_INPUT} flex-1`}
          />
          <Input
            type="time"
            aria-label="Time"
            value={customTime}
            onChange={(e) => setCustomTime(e.target.value)}
            className={`${DATE_INPUT} w-24`}
          />
        </div>
        <Button variant="primary" onClick={handleCustomSubmit} disabled={!customDate} className="w-full">
          {submitLabel}
        </Button>
      </div>
    </Modal>
  );
}
