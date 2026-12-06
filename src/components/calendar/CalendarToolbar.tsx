import { ChevronLeft, ChevronRight, Plus, CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/SegmentedControl";

export type CalendarView = "day" | "week" | "month";

const VIEW_OPTIONS: readonly SegmentedOption<CalendarView>[] = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

interface CalendarToolbarProps {
  currentDate: Date;
  view: CalendarView;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  onViewChange: (view: CalendarView) => void;
  onCreateEvent: () => void;
  onToggleCalendarList?: () => void;
  showCalendarListButton?: boolean;
}

export function CalendarToolbar({
  currentDate,
  view,
  onPrev,
  onNext,
  onToday,
  onViewChange,
  onCreateEvent,
  onToggleCalendarList,
  showCalendarListButton,
}: CalendarToolbarProps) {
  const title = formatTitle(currentDate, view);

  return (
    <div className="flex items-center justify-between px-6 py-3 border-b border-border-secondary">
      <div className="flex items-center gap-3">
        <h2 className="text-lg font-semibold text-text-primary">{title}</h2>
        <div className="flex items-center gap-1">
          <IconButton label="Previous" icon={<ChevronLeft className="size-4" />} variant="secondary" onClick={onPrev} />
          <Button variant="secondary" size="xs" onClick={onToday}>
            Today
          </Button>
          <IconButton label="Next" icon={<ChevronRight className="size-4" />} variant="secondary" onClick={onNext} />
        </div>
      </div>

      <div className="flex items-center gap-2">
        {showCalendarListButton && onToggleCalendarList && (
          <IconButton
            label="Toggle calendar list"
            icon={<CalendarDays className="size-4" />}
            variant="secondary"
            onClick={onToggleCalendarList}
          />
        )}
        <SegmentedControl aria-label="Calendar view" options={VIEW_OPTIONS} value={view} onValueChange={onViewChange} />
        <Button variant="primary" icon={<Plus className="size-3.5" />} onClick={onCreateEvent}>
          Create
        </Button>
      </div>
    </div>
  );
}

function formatTitle(date: Date, view: CalendarView): string {
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  if (view === "month") {
    return `${months[date.getMonth()]} ${date.getFullYear()}`;
  }
  if (view === "week") {
    const start = new Date(date);
    start.setDate(start.getDate() - start.getDay());
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    if (start.getMonth() === end.getMonth()) {
      return `${months[start.getMonth()]} ${start.getDate()}-${end.getDate()}, ${start.getFullYear()}`;
    }
    return `${months[start.getMonth()]?.slice(0, 3)} ${start.getDate()} - ${months[end.getMonth()]?.slice(0, 3)} ${end.getDate()}, ${end.getFullYear()}`;
  }
  return date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}
