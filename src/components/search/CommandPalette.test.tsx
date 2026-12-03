import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { CommandPalette } from "./CommandPalette";
import { useUIStore } from "@/stores/uiStore";

const navigateToLabel = vi.fn();

vi.mock("@/router/navigate", () => ({
  navigateToLabel: (...args: unknown[]) => navigateToLabel(...args),
  navigateBack: vi.fn(),
  getSelectedThreadId: () => null,
}));
vi.mock("@/hooks/useRouteNavigation", () => ({ useActiveLabel: () => "inbox" }));
vi.mock("@/services/db/templates", () => ({ getTemplatesForAccount: vi.fn().mockResolvedValue([]) }));
vi.mock("@/services/gmail/tokenManager", () => ({ getGmailClient: vi.fn() }));

// jsdom has no CSS.supports, which the dialog's scroll lock calls on a timer.
if (typeof CSS === "undefined") vi.stubGlobal("CSS", { supports: () => false });
else if (typeof CSS.supports !== "function") Object.assign(CSS, { supports: () => false });

async function open(onClose = vi.fn()) {
  render(<CommandPalette isOpen onClose={onClose} />);
  await act(async () => {});
  return onClose;
}

describe("CommandPalette", () => {
  beforeEach(() => {
    navigateToLabel.mockClear();
  });

  it("focuses the search field and lists commands by category", async () => {
    await open();
    const input = screen.getByRole("combobox", { name: "Search commands" });
    expect(document.activeElement).toBe(input);
    expect(screen.getByRole("group", { name: "Navigation" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Go to Inbox/ })).toBeInTheDocument();
  });

  it("filters by label or category", async () => {
    await open();
    const input = screen.getByRole("combobox", { name: "Search commands" });

    fireEvent.change(input, { target: { value: "starred" } });
    await act(async () => {});
    expect(screen.getByRole("option", { name: /Go to Starred/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Go to Inbox/ })).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "tasks" } });
    await act(async () => {});
    expect(screen.getByRole("option", { name: /Create Task$/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /Toggle Task Panel/ })).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "zzzz" } });
    await act(async () => {});
    expect(screen.getByText("No commands found")).toBeInTheDocument();
  });

  it("runs the highlighted command with Enter and closes", async () => {
    const onClose = await open();
    const input = screen.getByRole("combobox", { name: "Search commands" });

    fireEvent.change(input, { target: { value: "drafts" } });
    await act(async () => {});
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    await act(async () => {});

    expect(navigateToLabel).toHaveBeenCalledWith("drafts");
    expect(onClose).toHaveBeenCalled();
  });

  it("runs a command on click", async () => {
    const setTheme = vi.fn();
    useUIStore.setState({ setTheme });
    const onClose = await open();

    fireEvent.click(screen.getByRole("option", { name: /Switch to Dark Theme/ }));
    await act(async () => {});

    expect(setTheme).toHaveBeenCalledWith("dark");
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on Escape even with text typed", async () => {
    const onClose = await open();
    const input = screen.getByRole("combobox", { name: "Search commands" });
    fireEvent.change(input, { target: { value: "go" } });
    await act(async () => {});

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await act(async () => {});

    expect(onClose).toHaveBeenCalled();
  });
});
