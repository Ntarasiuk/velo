import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { Archive, Trash2, Star } from "lucide-react";

vi.mock("@/stores/contextMenuStore", () => ({
  useContextMenuStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) => selector({
      menuType: null,
      position: { x: 0, y: 0 },
      data: {},
      openMenu: vi.fn(),
      closeMenu: vi.fn(),
    }),
    { getState: () => ({ menuType: null, closeMenu: vi.fn() }) },
  ),
}));

describe("ContextMenu", () => {
  const onClose = vi.fn();

  const baseItems: ContextMenuItem[] = [
    { id: "archive", label: "Archive", icon: Archive, shortcut: "e", action: vi.fn() },
    { id: "sep-1", label: "", separator: true },
    { id: "delete", label: "Delete", icon: Trash2, danger: true, action: vi.fn() },
    { id: "star", label: "Star", icon: Star, shortcut: "s", disabled: true, action: vi.fn() },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should render menu items", () => {
    render(
      <ContextMenu items={baseItems} position={{ x: 100, y: 100 }} onClose={onClose} />,
    );

    expect(screen.getByText("Archive")).toBeInTheDocument();
    expect(screen.getByText("Delete")).toBeInTheDocument();
    expect(screen.getByText("Star")).toBeInTheDocument();
  });

  it("should render separators", () => {
    render(
      <ContextMenu items={baseItems} position={{ x: 100, y: 100 }} onClose={onClose} />,
    );

    const separators = screen.getAllByRole("separator");
    expect(separators).toHaveLength(1);
  });

  it("should render shortcuts", () => {
    render(
      <ContextMenu items={baseItems} position={{ x: 100, y: 100 }} onClose={onClose} />,
    );

    expect(screen.getByText("e")).toBeInTheDocument();
    expect(screen.getByText("s")).toBeInTheDocument();
  });

  it("should call action and close on click", () => {
    render(
      <ContextMenu items={baseItems} position={{ x: 100, y: 100 }} onClose={onClose} />,
    );

    fireEvent.click(screen.getByText("Archive"));
    expect(baseItems[0]!.action).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("should not call action on disabled item click", () => {
    render(
      <ContextMenu items={baseItems} position={{ x: 100, y: 100 }} onClose={onClose} />,
    );

    fireEvent.click(screen.getByText("Star"));
    expect(baseItems[3]!.action).not.toHaveBeenCalled();
  });

  it("should apply danger styling", () => {
    render(
      <ContextMenu items={baseItems} position={{ x: 100, y: 100 }} onClose={onClose} />,
    );

    const deleteItem = screen.getByRole("menuitem", { name: "Delete" });
    expect(deleteItem).toHaveAttribute("data-destructive");
    expect(deleteItem.className).toContain("text-danger");
  });

  it("should apply disabled styling", () => {
    render(
      <ContextMenu items={baseItems} position={{ x: 100, y: 100 }} onClose={onClose} />,
    );

    const starItem = screen.getByRole("menuitem", { name: "Star" });
    expect(starItem).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: "Archive" })).not.toHaveAttribute("aria-disabled");
  });

  it("should take focus on open and navigate with keyboard ArrowDown", async () => {
    render(
      <ContextMenu items={baseItems} position={{ x: 100, y: 100 }} onClose={onClose} />,
    );
    await act(async () => {});

    expect(document.activeElement).toBe(screen.getByRole("menu"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(screen.getByRole("menuitem", { name: "Archive" })).toHaveAttribute("data-highlighted");
  });

  it("should select focused item with Enter", async () => {
    render(
      <ContextMenu items={baseItems} position={{ x: 100, y: 100 }} onClose={onClose} />,
    );
    await act(async () => {});

    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(baseItems[0]!.action).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("should close on Escape without the key reaching app shortcuts on window", async () => {
    const windowKeys = vi.fn();
    window.addEventListener("keydown", windowKeys);
    render(
      <ContextMenu items={baseItems} position={{ x: 100, y: 100 }} onClose={onClose} />,
    );
    await act(async () => {});

    fireEvent.keyDown(document.activeElement!, { key: "e" });
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    window.removeEventListener("keydown", windowKeys);
    expect(onClose).toHaveBeenCalled();
    expect(windowKeys).not.toHaveBeenCalled();
  });

  it("should open a submenu with ArrowRight and toggle checked items without closing", async () => {
    const work = vi.fn();
    const items: ContextMenuItem[] = [
      {
        id: "label",
        label: "Apply Label",
        children: [{ id: "label-1", label: "Work", checked: false, action: work }],
      },
    ];
    render(<ContextMenu items={items} position={{ x: 0, y: 0 }} onClose={onClose} />);
    await act(async () => {});

    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    await act(async () => {});
    const workItem = screen.getByRole("menuitemcheckbox", { name: "Work" });
    expect(workItem).toHaveAttribute("aria-checked", "false");
    fireEvent.click(workItem);
    expect(work).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("should render with role=menu", () => {
    render(
      <ContextMenu items={baseItems} position={{ x: 100, y: 100 }} onClose={onClose} />,
    );

    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("should render items with role=menuitem", () => {
    render(
      <ContextMenu items={baseItems} position={{ x: 100, y: 100 }} onClose={onClose} />,
    );

    const menuItems = screen.getAllByRole("menuitem");
    // 3 items (separator doesn't count as menuitem); names exclude the shortcut hint
    expect(menuItems.map((item) => item.textContent)).toEqual(["Archivee", "Delete", "Stars"]);
    expect(screen.getByRole("menuitem", { name: "Archive" })).toBeInTheDocument();
    expect(menuItems).toHaveLength(3);
  });

  it("should render submenu indicator for items with children", () => {
    const itemsWithSubmenu: ContextMenuItem[] = [
      {
        id: "label",
        label: "Apply Label",
        children: [
          { id: "label-1", label: "Work", action: vi.fn() },
          { id: "label-2", label: "Personal", action: vi.fn() },
        ],
      },
    ];

    render(
      <ContextMenu items={itemsWithSubmenu} position={{ x: 100, y: 100 }} onClose={onClose} />,
    );

    expect(screen.getByText("Apply Label")).toBeInTheDocument();
  });

  it("should render checked items with checkmarks", () => {
    const checkedItems: ContextMenuItem[] = [
      { id: "item-checked", label: "Checked Item", checked: true, action: vi.fn() },
      { id: "item-unchecked", label: "Unchecked Item", checked: false, action: vi.fn() },
    ];

    render(
      <ContextMenu items={checkedItems} position={{ x: 100, y: 100 }} onClose={onClose} />,
    );

    expect(screen.getByRole("menuitemcheckbox", { name: "Checked Item" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("menuitemcheckbox", { name: "Unchecked Item" })).toHaveAttribute("aria-checked", "false");
  });
});
