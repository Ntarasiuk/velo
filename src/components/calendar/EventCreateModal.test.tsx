import { act, fireEvent, render, screen } from "@testing-library/react";
import { EventCreateModal } from "./EventCreateModal";
import type { DbCalendar } from "@/services/db/calendars";

function makeCalendar(overrides: Partial<DbCalendar>): DbCalendar {
  return {
    id: "cal-1",
    account_id: "acc-1",
    provider: "google",
    remote_id: "remote-1",
    display_name: "Work",
    color: null,
    is_primary: 0,
    is_visible: 1,
    sync_token: null,
    ctag: null,
    created_at: 0,
    updated_at: 0,
    ...overrides,
  };
}

// jsdom has no CSS.supports; ui-sdk's scroll lock calls it on a timer after a popup opens.
beforeAll(() => {
  if (typeof CSS.supports !== "function") {
    Object.defineProperty(CSS, "supports", { value: () => false, configurable: true });
  }
});

describe("EventCreateModal", () => {
  it("creates an event on the chosen calendar", async () => {
    const onCreate = vi.fn();
    render(
      <EventCreateModal
        calendars={[
          makeCalendar({ id: "a", display_name: "Main", is_primary: 1 }),
          makeCalendar({ id: "b", display_name: "Side" }),
        ]}
        onClose={vi.fn()}
        onCreate={onCreate}
      />,
    );
    await act(async () => {});

    const create = screen.getByRole("button", { name: "Create" });
    expect(create).toBeDisabled();

    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: " Standup " } });
    fireEvent.change(screen.getByRole("textbox", { name: "Description" }), { target: { value: "Daily" } });

    const trigger = screen.getByRole("combobox", { name: "Calendar" });
    expect(trigger).toHaveTextContent("Main (Primary)");
    fireEvent.click(trigger);
    await act(async () => {});
    fireEvent.click(screen.getByRole("option", { name: "Side" }));
    await act(async () => {});

    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ summary: "Standup", description: "Daily", calendarId: "b" }),
    );
  });

  it("hides the calendar picker with one calendar", async () => {
    render(<EventCreateModal calendars={[makeCalendar({})]} onClose={vi.fn()} onCreate={vi.fn()} />);
    await act(async () => {});
    expect(screen.queryByRole("combobox", { name: "Calendar" })).not.toBeInTheDocument();
  });
});
