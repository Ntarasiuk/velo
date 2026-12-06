import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { UndoSendToast } from "./UndoSendToast";
import { useComposerStore } from "@/stores/composerStore";
import { scheduleSend } from "@/services/composer/pendingSend";

const sendEmail = vi.fn();
vi.mock("@/services/emailActions", () => ({ sendEmail: (...args: unknown[]) => sendEmail(...args) }));
vi.mock("@/services/db/settings", () => ({ getSetting: vi.fn().mockResolvedValue("10") }));

describe("UndoSendToast", () => {
  beforeEach(() => {
    useComposerStore.setState({ undoSendVisible: false, undoSendTimer: null });
    sendEmail.mockReset();
  });

  it("shows while sending and Undo cancels the send and restores the message", async () => {
    const restore = vi.fn();
    render(<UndoSendToast />);
    expect(screen.queryByText("Sending email...")).not.toBeInTheDocument();

    await act(async () => {
      await scheduleSend({ accountId: "a", raw: "raw", restore });
    });
    expect(await screen.findByText("Sending email...")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await act(async () => {});
    expect(useComposerStore.getState().undoSendVisible).toBe(false);
    expect(restore).toHaveBeenCalledOnce();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
