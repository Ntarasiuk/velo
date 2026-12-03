import { render, screen, fireEvent } from "@testing-library/react";
import { Switch } from "./Switch";

describe("Switch", () => {
  it("is named by its label and toggles on click", () => {
    const onCheckedChange = vi.fn();
    render(<Switch label="Send & archive" checked={false} onCheckedChange={onCheckedChange} />);
    const control = screen.getByRole("switch", { name: "Send & archive" });
    expect(control).toHaveAttribute("aria-checked", "false");
    fireEvent.click(control);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it("takes an aria-label when there's no visible text", () => {
    const onCheckedChange = vi.fn();
    render(<Switch aria-label="Enable filter" checked onCheckedChange={onCheckedChange} />);
    const control = screen.getByRole("switch", { name: "Enable filter" });
    expect(control).toHaveAttribute("aria-checked", "true");
    fireEvent.click(control);
    expect(onCheckedChange).toHaveBeenCalledWith(false);
  });
});
