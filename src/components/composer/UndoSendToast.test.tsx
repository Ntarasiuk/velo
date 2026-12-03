import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { UndoSendToast } from "./UndoSendToast";
import { useComposerStore } from "@/stores/composerStore";

describe("UndoSendToast", () => {
  beforeEach(() => {
    useComposerStore.setState({ undoSendVisible: false, undoSendTimer: null });
  });

  it("shows while sending and Undo cancels the pending send", async () => {
    const send = vi.fn();
    const timer = setTimeout(send, 10_000);
    render(<UndoSendToast />);
    expect(screen.queryByText("Sending email...")).not.toBeInTheDocument();

    await act(async () => {
      useComposerStore.setState({ undoSendVisible: true, undoSendTimer: timer });
    });
    expect(await screen.findByText("Sending email...")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await act(async () => {});
    expect(useComposerStore.getState().undoSendVisible).toBe(false);
    expect(useComposerStore.getState().undoSendTimer).toBeNull();
    clearTimeout(timer);
  });
});
