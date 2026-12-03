import { render, screen, fireEvent, act } from "@testing-library/react";
import { Archive, MoreHorizontal } from "lucide-react";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "./Menu";
import { IconButton } from "./IconButton";

describe("Menu", () => {
  it("opens from an IconButton trigger and runs the chosen item", async () => {
    const onAction = vi.fn();
    render(
      <Menu onAction={onAction}>
        <MenuTrigger render={<IconButton label="More actions" icon={<MoreHorizontal />} />} />
        <MenuContent>
          <MenuItem value="archive" icon={<Archive />} shortcut="e">
            Archive
          </MenuItem>
          <MenuSeparator />
          <MenuItem value="delete" destructive>
            Delete
          </MenuItem>
        </MenuContent>
      </Menu>,
    );
    const trigger = screen.getByRole("button", { name: "More actions" });
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    fireEvent.click(trigger);
    await act(async () => {});
    fireEvent.click(screen.getByRole("menuitem", { name: "Archive" }));
    expect(onAction).toHaveBeenCalledWith("archive", expect.anything());
    await act(async () => {});
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("opens with the keyboard and moves through items with arrows", async () => {
    render(
      <Menu>
        <MenuTrigger>Sort</MenuTrigger>
        <MenuContent>
          <MenuItem value="date">Date</MenuItem>
          <MenuItem value="sender">Sender</MenuItem>
        </MenuContent>
      </Menu>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Sort" }), { key: "ArrowDown" });
    await act(async () => {});
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Date" }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Sender" }));
  });
});
