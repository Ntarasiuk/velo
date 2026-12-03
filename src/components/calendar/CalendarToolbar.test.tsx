import { act, fireEvent, render, screen } from "@testing-library/react";
import { CalendarToolbar } from "./CalendarToolbar";

function renderToolbar(overrides: Partial<Parameters<typeof CalendarToolbar>[0]> = {}) {
  const props = {
    currentDate: new Date(2026, 0, 15),
    view: "month" as const,
    onPrev: vi.fn(),
    onNext: vi.fn(),
    onToday: vi.fn(),
    onViewChange: vi.fn(),
    onCreateEvent: vi.fn(),
    ...overrides,
  };
  render(<CalendarToolbar {...props} />);
  return props;
}

describe("CalendarToolbar", () => {
  it("shows the month title and navigates", () => {
    const props = renderToolbar();
    expect(screen.getByRole("heading", { name: "January 2026" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(props.onPrev).toHaveBeenCalledTimes(1);
    expect(props.onToday).toHaveBeenCalledTimes(1);
    expect(props.onNext).toHaveBeenCalledTimes(1);
    expect(props.onCreateEvent).toHaveBeenCalledTimes(1);
  });

  it("switches views through the segmented control", async () => {
    const props = renderToolbar();
    expect(screen.getByRole("radio", { name: "Month" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "Week" }));
    await act(async () => {});
    expect(props.onViewChange).toHaveBeenCalledWith("week");
  });

  it("shows the calendar list toggle only when asked", () => {
    const onToggleCalendarList = vi.fn();
    renderToolbar({ onToggleCalendarList, showCalendarListButton: true });
    fireEvent.click(screen.getByRole("button", { name: "Toggle calendar list" }));
    expect(onToggleCalendarList).toHaveBeenCalledTimes(1);
  });
});
