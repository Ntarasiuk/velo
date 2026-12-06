import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import { Composer } from "./Composer";
import { useComposerStore } from "@/stores/composerStore";
import { useAccountStore } from "@/stores/accountStore";
import { detectPlatform } from "@tanstack/react-hotkeys";
import { useShortcutStore } from "@/stores/shortcutStore";

const MOD = detectPlatform() === "mac" ? { metaKey: true } : { ctrlKey: true };

const startAutoSave = vi.fn();
const stopAutoSave = vi.fn();
vi.mock("@/services/composer/draftAutoSave", () => ({
  startAutoSave: (...args: unknown[]) => startAutoSave(...args),
  stopAutoSave: () => stopAutoSave(),
  stopAutoSaveAndSettle: async () => stopAutoSave(),
  flushAutoSave: vi.fn(async () => {}),
}));
const sendEmail = vi.fn();
vi.mock("@/services/emailActions", () => ({
  sendEmail: (...args: unknown[]) => sendEmail(...args),
  archiveThread: vi.fn(),
  deleteDraft: vi.fn(),
}));
vi.mock("@/services/db/contacts", () => ({
  searchContacts: vi.fn().mockResolvedValue([]),
  upsertContact: vi.fn(),
}));
vi.mock("@/services/db/settings", () => ({ getSetting: vi.fn().mockResolvedValue("5") }));
vi.mock("@/services/db/scheduledEmails", () => ({ insertScheduledEmail: vi.fn() }));
vi.mock("@/services/db/signatures", () => ({
  getDefaultSignature: vi.fn().mockResolvedValue(null),
  getSignaturesForAccount: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/services/db/sendAsAliases", () => ({
  getAliasesForAccount: vi.fn().mockResolvedValue([]),
  mapDbAlias: vi.fn(),
}));
vi.mock("@/services/db/templates", () => ({
  getTemplatesForAccount: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/services/ai/providerManager", () => ({
  isAiAvailable: vi.fn().mockResolvedValue(false),
}));
vi.mock("@/services/db/messages", () => ({
  getReplyHeaders: vi.fn().mockResolvedValue({}),
  getMessageAddressing: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/utils/emailBuilder", () => ({ buildRawEmail: vi.fn(() => "raw") }));

async function openComposer(opts: Parameters<ReturnType<typeof useComposerStore.getState>["openComposer"]>[0] = {}) {
  render(<Composer />);
  await act(async () => {
    useComposerStore.getState().openComposer(opts);
  });
}

describe("Composer", () => {
  beforeAll(() => {
    if (typeof CSS.supports !== "function") {
      Object.assign(CSS, { supports: () => false });
    }
  });

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    startAutoSave.mockClear();
    stopAutoSave.mockClear();
    sendEmail.mockReset();
    sendEmail.mockResolvedValue({ success: true });
    useAccountStore.setState({
      activeAccountId: "acc-1",
      accounts: [{ id: "acc-1", email: "me@example.com", displayName: "Me", avatarUrl: null, isActive: true, provider: "gmail_api" }],
    } as never);
    useComposerStore.getState().closeComposer();
    useComposerStore.setState({ undoSendVisible: false, undoSendTimer: null });
  });

  afterEach(() => {
    act(() => useComposerStore.getState().closeComposer());
    vi.useRealTimers();
  });

  it("opens as a named dialog and starts draft auto-save", async () => {
    await openComposer();
    expect(screen.getByRole("dialog", { name: "New Message" })).toBeInTheDocument();
    expect(startAutoSave).toHaveBeenCalledWith("acc-1");
  });

  it("sends with the platform's Mod+Enter (Cmd on macOS, Ctrl elsewhere)", async () => {
    await openComposer({ to: ["a@b.com"] });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Subject" }), { key: "Enter", ...MOD });
    await act(async () => {});
    expect(useComposerStore.getState().isOpen).toBe(false);
    expect(useComposerStore.getState().undoSendVisible).toBe(true);
    expect(stopAutoSave).toHaveBeenCalled();
    await act(async () => {
      await vi.runAllTimersAsync();
    });
  });

  it("sends with a rebound Send shortcut", async () => {
    useShortcutStore.setState({ customHotkeys: { "app.send": "Mod+Shift+Enter" } });
    try {
      await openComposer({ to: ["a@b.com"] });
      const subject = screen.getByRole("textbox", { name: "Subject" });
      fireEvent.keyDown(subject, { key: "Enter", ...MOD });
      await act(async () => {});
      expect(useComposerStore.getState().isOpen).toBe(true);
      fireEvent.keyDown(subject, { key: "Enter", shiftKey: true, ...MOD });
      await act(async () => {});
      expect(useComposerStore.getState().isOpen).toBe(false);
      await act(async () => {
        await vi.runAllTimersAsync();
      });
    } finally {
      useShortcutStore.setState({ customHotkeys: undefined });
    }
  });

  it("reopens the message when the send fails", async () => {
    sendEmail.mockResolvedValue({ success: false, error: "offline" });
    await openComposer({ to: ["a@b.com"], subject: "Hi" });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Subject" }), { key: "Enter", ...MOD });
    await act(async () => {});
    expect(useComposerStore.getState().isOpen).toBe(false);
    await act(async () => {
      await vi.runAllTimersAsync();
    });
    expect(sendEmail).toHaveBeenCalled();
    const state = useComposerStore.getState();
    expect(state.isOpen).toBe(true);
    expect(state.to).toEqual(["a@b.com"]);
    expect(state.subject).toBe("Hi");
  });

  it("does not send with Mod+Enter when there are no recipients", async () => {
    await openComposer();
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Subject" }), { key: "Enter", ...MOD });
    await act(async () => {});
    expect(useComposerStore.getState().isOpen).toBe(true);
  });

  it("keeps the composer open on Escape in a text field", async () => {
    await openComposer();
    const subject = screen.getByRole("textbox", { name: "Subject" });
    subject.focus();
    fireEvent.keyDown(subject, { key: "Escape" });
    await act(async () => {});
    expect(useComposerStore.getState().isOpen).toBe(true);
  });

  it("closes on Escape outside a text field, and from the close button", async () => {
    await openComposer();
    const ccBcc = screen.getByRole("button", { name: "Cc / Bcc" });
    ccBcc.focus();
    fireEvent.keyDown(ccBcc, { key: "Escape" });
    await act(async () => {});
    expect(useComposerStore.getState().isOpen).toBe(false);

    await openComposer();
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
    await act(async () => {});
    expect(useComposerStore.getState().isOpen).toBe(false);
  });

  it("names the formatting toolbar and its toggles", async () => {
    await openComposer();
    expect(screen.getByRole("toolbar", { name: "Formatting" })).toBeInTheDocument();
    const bold = screen.getByRole("button", { name: "Bold" });
    expect(bold).toHaveAttribute("aria-pressed", "false");
  });

  it("shows Cc and Bcc fields on request", async () => {
    await openComposer();
    fireEvent.click(screen.getByRole("button", { name: "Cc / Bcc" }));
    expect(screen.getByRole("combobox", { name: "Cc" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Bcc" })).toBeInTheDocument();
  });
});
