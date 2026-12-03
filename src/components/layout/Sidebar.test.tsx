import { act, fireEvent, render, screen } from "@testing-library/react";
import { DndContext } from "@dnd-kit/core";
import { Sidebar } from "./Sidebar";
import { useUIStore } from "@/stores/uiStore";
import { useAccountStore } from "@/stores/accountStore";
import { useLabelStore } from "@/stores/labelStore";
import { useSmartFolderStore } from "@/stores/smartFolderStore";

vi.mock("../accounts/AccountSwitcher", () => ({ AccountSwitcher: () => null }));
vi.mock("../labels/LabelForm", () => ({
  LabelForm: ({ label }: { label?: { name: string } | null }) => <div>Editing {label?.name ?? "new label"}</div>,
}));
vi.mock("@/hooks/useRouteNavigation", () => ({
  useActiveLabel: () => "inbox",
  useActiveCategory: () => "Primary",
}));
vi.mock("@/router/navigate", () => ({ navigateToLabel: vi.fn() }));

import { navigateToLabel } from "@/router/navigate";

function renderSidebar(collapsed = false) {
  return render(
    <DndContext>
      <Sidebar collapsed={collapsed} onAddAccount={vi.fn()} />
    </DndContext>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useUIStore.setState({
    sidebarNavConfig: null,
    inboxViewMode: "unified",
    setInboxViewMode: vi.fn(),
    isSyncingFolder: null,
    pendingOpsCount: 0,
  });
  useAccountStore.setState({ activeAccountId: "acc-1" });
  useLabelStore.setState({
    labels: [{ id: "Label_1", accountId: "acc-1", name: "Work", type: "user", colorBg: null, colorFg: null, sortOrder: 0 }],
    loadLabels: vi.fn(async () => {}),
  } as never);
  useSmartFolderStore.setState({
    folders: [],
    unreadCounts: {},
    loadFolders: vi.fn(async () => {}),
    refreshUnreadCounts: vi.fn(async () => {}),
  } as never);
});

describe("Sidebar", () => {
  it("navigates when a nav row is clicked", () => {
    renderSidebar();
    fireEvent.click(screen.getByRole("button", { name: /Starred/ }));
    expect(navigateToLabel).toHaveBeenCalledWith("starred");
  });

  it("toggles split inbox from a toggle beside the Inbox row, without navigating", () => {
    renderSidebar();
    const toggle = screen.getByRole("button", { name: "Split inbox" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(toggle.closest("button:not([aria-pressed])")).toBeNull();

    fireEvent.click(toggle);
    expect(useUIStore.getState().setInboxViewMode).toHaveBeenCalledWith("split");
    expect(navigateToLabel).not.toHaveBeenCalled();
  });

  it("opens the label editor from the edit button", async () => {
    renderSidebar();
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Edit label" }));
    expect(screen.getByText("Editing Work")).toBeInTheDocument();
    expect(navigateToLabel).not.toHaveBeenCalled();
  });

  it("names icon-only rows when collapsed", async () => {
    renderSidebar(true);
    await act(async () => {});
    expect(screen.getByRole("button", { name: "Inbox" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Compose" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Split inbox" })).not.toBeInTheDocument();
  });
});
