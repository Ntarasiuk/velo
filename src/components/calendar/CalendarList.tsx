import type { CSSProperties } from "react";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Check } from "lucide-react";
import type { DbCalendar } from "@/services/db/calendars";

interface CalendarListProps {
  calendars: DbCalendar[];
  onVisibilityChange: (calendarId: string, visible: boolean) => void;
}

export function CalendarList({ calendars, onVisibilityChange }: CalendarListProps) {
  return (
    <div className="w-52 border-r border-border-primary p-3 overflow-y-auto shrink-0">
      <h3 className="text-xs font-medium text-text-tertiary uppercase tracking-wider mb-2">
        Calendars
      </h3>
      <div className="space-y-1">
        {calendars.map((cal) => (
          <label
            key={cal.id}
            className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-bg-hover cursor-pointer transition-colors"
          >
            <Checkbox
              checked={!!cal.is_visible}
              onCheckedChange={(checked) => onVisibilityChange(cal.id, checked === true)}
              style={{ "--cal-color": cal.color ?? "var(--color-accent)" } as CSSProperties}
              className="size-3 shrink-0 rounded-sm border-2 border-border-primary bg-transparent p-0 text-white transition-colors data-checked:border-transparent data-checked:bg-(--cal-color)"
            >
              <CheckboxIndicator className="flex">
                <Check className="size-2" strokeWidth={3} aria-hidden="true" />
              </CheckboxIndicator>
            </Checkbox>
            <span className="text-sm text-text-primary truncate">
              {cal.display_name ?? "Calendar"}
            </span>
            {!!cal.is_primary && (
              <span className="text-[0.6rem] text-text-tertiary ml-auto shrink-0">Primary</span>
            )}
          </label>
        ))}
      </div>
    </div>
  );
}
