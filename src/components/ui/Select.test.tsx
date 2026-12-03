import { render, screen, fireEvent, act } from "@testing-library/react";
import { Select } from "./Select";

const themes = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const;

describe("Select", () => {
  it("is named by its label and shows the selected option", () => {
    render(<Select label="Theme" options={themes} value="dark" onValueChange={() => {}} />);
    const trigger = screen.getByRole("combobox", { name: "Theme" });
    expect(trigger).toHaveTextContent("Dark");
  });

  it("reports the chosen value", async () => {
    const onValueChange = vi.fn();
    render(<Select aria-label="Theme" options={themes} value="light" onValueChange={onValueChange} />);
    fireEvent.click(screen.getByRole("combobox", { name: "Theme" }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("option", { name: "System" }));
    expect(onValueChange).toHaveBeenCalledWith("system");
  });
});
