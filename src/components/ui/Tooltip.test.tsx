import { render, screen, fireEvent, act } from "@testing-library/react";
import { Archive } from "lucide-react";
import { Tooltip } from "./Tooltip";
import { Button } from "./Button";
import { IconButton } from "./IconButton";

describe("Tooltip", () => {
  it("describes a trigger that has text", async () => {
    render(
      <Tooltip content="Moves the thread out of the inbox">
        <Button>Archive</Button>
      </Tooltip>,
    );
    const button = screen.getByRole("button", { name: "Archive" });
    expect(button).toHaveAccessibleDescription("Moves the thread out of the inbox");
    await act(async () => {});
    expect(screen.getByRole("tooltip", { hidden: true })).toHaveTextContent("Moves the thread out of the inbox");
  });
});

describe("IconButton", () => {
  it("is named by its label through the tooltip, without the shortcut hint", () => {
    const onClick = vi.fn();
    render(<IconButton label="Archive" shortcut="e" icon={<Archive size={15} />} onClick={onClick} />);
    const button = screen.getByRole("button", { name: "Archive" });
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("uses aria-label when the tooltip is off", () => {
    render(<IconButton label="Print" tooltip={false} icon={<Archive />} />);
    expect(screen.getByRole("button", { name: "Print" })).toHaveAttribute("aria-label", "Print");
    expect(screen.queryByRole("tooltip", { hidden: true })).toBeNull();
  });
});
