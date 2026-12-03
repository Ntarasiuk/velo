import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { AskInbox } from "./AskInbox";
import { useAccountStore } from "@/stores/accountStore";

const askMyInbox = vi.fn();
vi.mock("@/services/ai/askInbox", () => ({ askMyInbox: (...args: unknown[]) => askMyInbox(...args) }));
vi.mock("@/router/navigate", () => ({ navigateToLabel: vi.fn() }));

// jsdom has no CSS.supports, which the dialog's scroll lock calls on a timer.
if (typeof CSS === "undefined") vi.stubGlobal("CSS", { supports: () => false });
else if (typeof CSS.supports !== "function") Object.assign(CSS, { supports: () => false });

describe("AskInbox", () => {
  it("asks on Enter and shows the answer", async () => {
    useAccountStore.setState({ activeAccountId: "acc" });
    askMyInbox.mockResolvedValue({ answer: "Tuesday at 3pm", sourceMessages: [] });
    render(<AskInbox isOpen onClose={() => {}} />);
    await act(async () => {});

    const input = screen.getByRole("textbox", { name: "Question" });
    expect(document.activeElement).toBe(input);
    expect(screen.getByRole("button", { name: "Ask" })).toBeDisabled();

    fireEvent.change(input, { target: { value: "When is the meeting?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await act(async () => {});

    expect(askMyInbox).toHaveBeenCalledWith("When is the meeting?", "acc");
    expect(screen.getByText("Tuesday at 3pm")).toBeInTheDocument();
  });

  it("closes from the header button", async () => {
    const onClose = vi.fn();
    render(<AskInbox isOpen onClose={onClose} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });
});
