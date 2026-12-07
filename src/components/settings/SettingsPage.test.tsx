import { render, screen, fireEvent, act } from "@testing-library/react";
import { Inbox, Star } from "lucide-react";

let tab = "general";
const setSetting = vi.fn(async () => {});
vi.mock("@tanstack/react-router", () => ({ useParams: () => ({ tab }) }));
vi.mock("@/router/navigate", () => ({ navigateToLabel: vi.fn(), navigateToSettings: vi.fn() }));
vi.mock("@/services/db/settings", () => ({
  getSetting: vi.fn(async () => null), setSetting: (...a: unknown[]) => setSetting(...(a as [])),
  getSecureSetting: vi.fn(async () => null), setSecureSetting: vi.fn(async () => {}),
}));
vi.mock("@/services/db/accounts", () => ({ deleteAccount: vi.fn(), getAccount: vi.fn(async () => null) }));
vi.mock("@/services/gmail/tokenManager", () => ({ removeClient: vi.fn(), reauthorizeAccount: vi.fn() }));
vi.mock("@/services/gmail/syncManager", () => ({ triggerSync: vi.fn(), forceFullSync: vi.fn(), resyncAccount: vi.fn(), setSyncIntervalSeconds: vi.fn(), getSyncIntervalSeconds: () => 60, SYNC_INTERVAL_SETTING: "sync_interval_seconds" }));
vi.mock("@/services/globalShortcut", () => ({ registerComposeShortcut: vi.fn(async () => {}), getCurrentShortcut: () => null, DEFAULT_SHORTCUT: "CmdOrCtrl+Shift+M" }));
vi.mock("@/services/db/sendAsAliases", () => ({ getAliasesForAccount: vi.fn(async () => []), setDefaultAlias: vi.fn(), mapDbAlias: (a: unknown) => a }));
vi.mock("@/services/db/pendingOperations", () => ({ getPendingOpsCount: async () => 0, getFailedOpsCount: async () => 2, retryFailedOperations: vi.fn(), clearFailedOperations: vi.fn() }));
vi.mock("@/services/db/bundleRules", () => ({ getBundleRules: async () => [{ category: "Newsletters", is_bundled: 1, delivery_enabled: 1, delivery_schedule: JSON.stringify({ days: [1, 3], hour: 9, minute: 30 }) }], setBundleRule: vi.fn(async () => {}) }));
vi.mock("@/components/layout/Sidebar", () => ({ ALL_NAV_ITEMS: [{ id: "inbox", label: "Inbox", icon: Inbox }, { id: "starred", label: "Starred", icon: Star }] }));
vi.mock("./SignatureEditor", () => ({ SignatureEditor: () => null }));
vi.mock("./TemplateEditor", () => ({ TemplateEditor: () => null }));
vi.mock("./FilterEditor", () => ({ FilterEditor: () => null }));
vi.mock("./LabelEditor", () => ({ LabelEditor: () => null }));
vi.mock("./ContactEditor", () => ({ ContactEditor: () => null }));
vi.mock("./SubscriptionManager", () => ({ SubscriptionManager: () => null }));
vi.mock("./SmartFolderEditor", () => ({ SmartFolderEditor: () => null }));
vi.mock("./QuickStepEditor", () => ({ QuickStepEditor: () => null }));
vi.mock("./SmartLabelEditor", () => ({ SmartLabelEditor: () => null }));
vi.mock("./GoogleConnectionsSection", () => ({ GoogleConnectionsSection: () => null }));

import { SettingsPage } from "./SettingsPage";
import { useAccountStore } from "@/stores/accountStore";
import { useUIStore } from "@/stores/uiStore";
import { useShortcutStore } from "@/stores/shortcutStore";
import { ShortcutsProvider } from "@/components/shortcuts/ShortcutsProvider";
import { HotkeyManager } from "@tanstack/react-hotkeys";
import type { ReactNode } from "react";

const MAC = { platform: "mac" } as const;
function Shortcuts({ children }: { children: ReactNode }) {
  return <ShortcutsProvider defaultOptions={MAC}>{children}</ShortcutsProvider>;
}

describe("SettingsPage", () => {
  afterEach(() => {
    HotkeyManager.resetInstance();
    useShortcutStore.setState({ customHotkeys: undefined });
  });
  beforeEach(() => {
    useAccountStore.setState({ accounts: [{ id: "a1", email: "a@b.c", displayName: "A", isActive: true, provider: "gmail_api" } as never], activeAccountId: "a1" } as never);
  });
  for (const t of ["general", "accounts", "mail", "ai", "about", "notifications", "shortcuts"]) {
    it(`renders ${t}`, async () => {
      tab = t;
      render(<SettingsPage />, { wrapper: Shortcuts });
      await act(async () => {});
      expect(screen.getByRole("tab", { selected: true })).toBeInTheDocument();
      expect(screen.getByRole("tabpanel")).toBeInTheDocument();
    });
  }
  it("general controls work", async () => {
    tab = "general";
    render(<SettingsPage />, { wrapper: Shortcuts });
    await act(async () => {});
    const sw = screen.getByRole("switch", { name: "Reduce motion" });
    const before = useUIStore.getState().reduceMotion;
    fireEvent.click(sw);
    expect(useUIStore.getState().reduceMotion).toBe(!before);
    const radios = screen.getAllByRole("radio");
    expect(radios.length).toBeGreaterThan(1);
    fireEvent.click(radios[1]!);
    expect(screen.getByRole("radiogroup", { name: "Theme" })).toBeInTheDocument();
  });
  it("mail sidebar editor", async () => {
    tab = "mail";
    render(<SettingsPage />, { wrapper: Shortcuts });
    await act(async () => {});
    expect(screen.getByRole("switch", { name: "Inbox is always visible" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move Starred up" })).toBeInTheDocument();
  });
  it("notifications chips + bundle", async () => {
    tab = "notifications";
    render(<SettingsPage />, { wrapper: Shortcuts });
    await act(async () => {});
    const primary = screen.getByRole("button", { name: "Primary" });
    expect(primary).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Social" }));
    await act(async () => {});
    expect(setSetting).toHaveBeenCalledWith("notify_categories", "Primary,Social");
  });
  it("ai bundle", async () => {
    tab = "ai";
    render(<SettingsPage />, { wrapper: Shortcuts });
    await act(async () => {});
    expect(screen.getByRole("checkbox", { name: "Bundle", checked: true })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Newsletters delivery time" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mon" })).toHaveAttribute("aria-pressed", "true");
  });
  describe("shortcuts", () => {
    const pressKey = (key: string, init: KeyboardEventInit = {}) =>
      fireEvent.keyDown(window, { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, ...init });

    it("rebinds a shortcut with the recorder and saves it", async () => {
      tab = "shortcuts";
      render(<SettingsPage />, { wrapper: Shortcuts });
      await act(async () => {});
      fireEvent.click(screen.getByRole("button", { name: "E" }));
      expect(screen.getByRole("button", { name: "Press key..." })).toBeInTheDocument();
      pressKey("q");
      await act(async () => {});
      expect(screen.getByRole("button", { name: "Q" })).toBeInTheDocument();
      expect(setSetting).toHaveBeenCalledWith("custom_hotkeys", JSON.stringify({ "action.archive": "Q" }));

      fireEvent.click(screen.getByRole("button", { name: "Reset to E" }));
      await act(async () => {});
      expect(setSetting).toHaveBeenLastCalledWith("custom_hotkeys", "{}");
    });

    it("rejects a key another shortcut uses and keeps listening", async () => {
      tab = "shortcuts";
      render(<SettingsPage />, { wrapper: Shortcuts });
      await act(async () => {});
      fireEvent.click(screen.getByRole("button", { name: "E" }));
      pressKey("j");
      await act(async () => {});
      expect(screen.getByRole("alert")).toHaveTextContent('Already used by "Next thread"');
      pressKey("Escape");
      await act(async () => {});
      expect(screen.getByRole("button", { name: "E" })).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });
});
