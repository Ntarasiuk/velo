import { render, screen, fireEvent, act } from "@testing-library/react";
import { HelpCircle } from "lucide-react";
import { Popover, PopoverClose, PopoverContent, PopoverTitle, PopoverTrigger } from "./Popover";
import { IconButton } from "./IconButton";

describe("Popover", () => {
  it("opens from its trigger as a dialog named by its title, and closes back to the trigger", async () => {
    render(
      <Popover>
        <PopoverTrigger>Details</PopoverTrigger>
        <PopoverContent>
          <PopoverTitle>Sender details</PopoverTitle>
          <PopoverClose>Done</PopoverClose>
        </PopoverContent>
      </Popover>,
    );
    const trigger = screen.getByRole("button", { name: "Details" });
    fireEvent.click(trigger);
    await act(async () => {});
    expect(screen.getByRole("dialog", { name: "Sender details" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("can use an IconButton as its trigger", async () => {
    render(
      <Popover>
        <PopoverTrigger render={<IconButton label="Help" icon={<HelpCircle />} />} />
        <PopoverContent aria-label="Help">Tips</PopoverContent>
      </Popover>,
    );
    const trigger = screen.getByRole("button", { name: "Help" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    await act(async () => {});
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Tips")).toBeInTheDocument();
  });
});
