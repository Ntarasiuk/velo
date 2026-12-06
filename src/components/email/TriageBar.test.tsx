import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const correctTier = vi.fn((..._a: unknown[]) => Promise.resolve());
const acceptSuggestion = vi.fn((..._a: unknown[]) => Promise.resolve());
const undoApplied = vi.fn((..._a: unknown[]) => Promise.resolve());

vi.mock("@/services/db/decisions", async (original) => ({
  ...(await original<typeof import("@/services/db/decisions")>()),
  getDecision: () =>
    Promise.resolve({
      account_id: "a", thread_id: "t", tier: "can_wait", tier_override: null, dismissed: 0,
      reason: "Looks like a receipt or booking", label_id: "L1",
      applied: [{ action: "label", labelId: "L1" }], suggestions: [{ action: "set_aside" }],
    }),
}));
vi.mock("@/services/triage/actions", () => ({
  correctTier: (...a: unknown[]) => correctTier(...a),
  acceptSuggestion: (...a: unknown[]) => acceptSuggestion(...a),
  undoApplied: (...a: unknown[]) => undoApplied(...a),
  dismissSuggestion: vi.fn(),
  markDone: vi.fn(),
}));
vi.mock("@/stores/labelStore", () => ({
  useLabelStore: (sel: (s: { labels: { id: string; name: string }[] }) => unknown) => sel({ labels: [{ id: "L1", name: "housing" }] }),
}));

import { TriageBar } from "./TriageBar";

describe("TriageBar", () => {
  it("shows the tier, reason, what was done and what is offered", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TriageBar accountId="a" threadId="t" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Looks like a receipt or booking")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Can wait" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/Labelled “housing”/)).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "Needs you" }));
    expect(correctTier).toHaveBeenCalledWith("a", "t", "needs_you");
    fireEvent.click(screen.getByRole("button", { name: "Set aside" }));
    expect(acceptSuggestion).toHaveBeenCalledWith("a", "t", { action: "set_aside" });
    fireEvent.click(screen.getByRole("button", { name: /Undo: Labelled/ }));
    expect(undoApplied).toHaveBeenCalledWith("a", "t", { action: "label", labelId: "L1" });
  });
});
