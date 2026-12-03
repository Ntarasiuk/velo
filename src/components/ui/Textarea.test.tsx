import { render, screen, fireEvent } from "@testing-library/react";
import { Textarea } from "./Textarea";

describe("Textarea", () => {
  it("is named by its label and passes value changes through", () => {
    const onChange = vi.fn();
    render(<Textarea label="Signature" value="Best," onChange={onChange} />);
    const box = screen.getByRole("textbox", { name: "Signature" });
    expect(box).toHaveValue("Best,");
    fireEvent.change(box, { target: { value: "Cheers," } });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("shows an error and marks the field invalid", () => {
    render(<Textarea label="Prompt" error="Required" />);
    expect(screen.getByText("Required")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Prompt" })).toHaveAttribute("aria-invalid", "true");
  });
});
