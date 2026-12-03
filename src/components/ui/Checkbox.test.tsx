import { render, screen, fireEvent } from "@testing-library/react";
import { Checkbox } from "./Checkbox";

describe("Checkbox", () => {
  it("is named by its label and reports a boolean", () => {
    const onCheckedChange = vi.fn();
    render(<Checkbox label="Bundle" checked={false} onCheckedChange={onCheckedChange} />);
    const box = screen.getByRole("checkbox", { name: "Bundle" });
    expect(box).toHaveAttribute("aria-checked", "false");
    fireEvent.click(box);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it("shows mixed state when indeterminate", () => {
    render(<Checkbox aria-label="Select all" indeterminate onCheckedChange={() => {}} />);
    expect(screen.getByRole("checkbox", { name: "Select all" })).toHaveAttribute("aria-checked", "mixed");
  });
});
