import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { AccountSwitcher } from "./AccountSwitcher";
import { useAccountStore } from "@/stores/accountStore";

vi.mock("@/services/db/settings", () => ({
  setSetting: vi.fn().mockResolvedValue(undefined),
}));

const TWO_ACCOUNTS = [
  { id: "1", email: "john@example.com", displayName: "John Doe", avatarUrl: null, isActive: true },
  { id: "2", email: "jane@example.com", displayName: "Jane Smith", avatarUrl: null, isActive: false },
];

describe("AccountSwitcher", () => {
  beforeEach(() => {
    useAccountStore.setState({
      accounts: [],
      activeAccountId: null,
      unifiedInbox: false,
    });
  });

  it("shows add account button when no accounts", () => {
    render(<AccountSwitcher collapsed={false} onAddAccount={() => {}} />);
    expect(screen.getByText("Add Account")).toBeInTheDocument();
  });

  it("shows initial letter when avatarUrl is null", () => {
    useAccountStore.setState({
      accounts: [
        {
          id: "1",
          email: "john@example.com",
          displayName: "John Doe",
          avatarUrl: null,
          isActive: true,
        },
      ],
      activeAccountId: "1",
    });

    render(<AccountSwitcher collapsed={false} onAddAccount={() => {}} />);
    expect(screen.getByText("J")).toBeInTheDocument();
  });

  it("shows initial letter when avatar image fails to load", () => {
    useAccountStore.setState({
      accounts: [
        {
          id: "1",
          email: "john@example.com",
          displayName: "John Doe",
          avatarUrl: "https://broken-url.example.com/avatar.png",
          isActive: true,
        },
      ],
      activeAccountId: "1",
    });

    render(<AccountSwitcher collapsed={false} onAddAccount={() => {}} />);

    const img = screen.getByRole("img");
    fireEvent.error(img);

    expect(screen.getByText("J")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("falls back to email initial when displayName is null", () => {
    useAccountStore.setState({
      accounts: [
        {
          id: "1",
          email: "alice@example.com",
          displayName: null,
          avatarUrl: null,
          isActive: true,
        },
      ],
      activeAccountId: "1",
    });

    render(<AccountSwitcher collapsed={false} onAddAccount={() => {}} />);
    expect(screen.getByText("A")).toBeInTheDocument();
  });

  it("shows display name and email in trigger when expanded", () => {
    useAccountStore.setState({
      accounts: [
        {
          id: "1",
          email: "john@example.com",
          displayName: "John Doe",
          avatarUrl: null,
          isActive: true,
        },
      ],
      activeAccountId: "1",
    });

    render(<AccountSwitcher collapsed={false} onAddAccount={() => {}} />);
    expect(screen.getByText("John Doe")).toBeInTheDocument();
    expect(screen.getByText("john@example.com")).toBeInTheDocument();
  });

  it("opens a menu with every account and Add account", async () => {
    useAccountStore.setState({ accounts: TWO_ACCOUNTS, activeAccountId: "1" });
    render(<AccountSwitcher collapsed={false} onAddAccount={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: /John Doe/ }));
    await act(async () => {});

    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(screen.getByRole("menuitemradio", { name: /Jane Smith/ })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("menuitemradio", { name: /John Doe/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("menuitemradio", { name: /All accounts/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Add account" })).toBeInTheDocument();
  });

  it("switches account and closes the menu", async () => {
    useAccountStore.setState({ accounts: TWO_ACCOUNTS, activeAccountId: "1", unifiedInbox: true });
    render(<AccountSwitcher collapsed={false} onAddAccount={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: /All accounts/ }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Jane Smith/ }));
    await act(async () => {});

    expect(useAccountStore.getState().activeAccountId).toBe("2");
    expect(useAccountStore.getState().unifiedInbox).toBe(false);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("switches to all accounts", async () => {
    useAccountStore.setState({ accounts: TWO_ACCOUNTS, activeAccountId: "1" });
    render(<AccountSwitcher collapsed={false} onAddAccount={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: /John Doe/ }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("menuitemradio", { name: /All accounts/ }));
    await act(async () => {});

    expect(useAccountStore.getState().unifiedInbox).toBe(true);
  });

  it("calls onAddAccount from the menu", async () => {
    useAccountStore.setState({ accounts: TWO_ACCOUNTS, activeAccountId: "1" });
    const onAddAccount = vi.fn();
    render(<AccountSwitcher collapsed={false} onAddAccount={onAddAccount} />);

    fireEvent.click(screen.getByRole("button", { name: /John Doe/ }));
    await act(async () => {});
    fireEvent.click(screen.getByRole("menuitem", { name: "Add account" }));
    await act(async () => {});

    expect(onAddAccount).toHaveBeenCalledOnce();
  });
});
