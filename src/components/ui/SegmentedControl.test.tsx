import { render, screen, fireEvent } from "@testing-library/react";
import { SegmentedControl } from "./SegmentedControl";

const views = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
] as const;

describe("SegmentedControl", () => {
  it("is a named radio group that reports the chosen value", () => {
    const onValueChange = vi.fn();
    render(<SegmentedControl aria-label="Calendar view" options={views} value="week" onValueChange={onValueChange} />);
    expect(screen.getByRole("radiogroup", { name: "Calendar view" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Week" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: "Month" }));
    expect(onValueChange).toHaveBeenCalledWith("month");
  });

  it("moves the choice with arrow keys", () => {
    const onValueChange = vi.fn();
    render(<SegmentedControl aria-label="Calendar view" options={views} value="week" onValueChange={onValueChange} />);
    fireEvent.keyDown(screen.getByRole("radio", { name: "Week" }), { key: "ArrowRight" });
    expect(onValueChange).toHaveBeenCalledWith("month");
  });
});
