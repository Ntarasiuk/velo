import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState } from "react";
import { render, fireEvent, screen, act } from "@testing-library/react";
import { AddressInput } from "./AddressInput";

const mockSearchContacts = vi.fn().mockResolvedValue([]);
vi.mock("@/services/db/contacts", () => ({
  searchContacts: (...args: unknown[]) => mockSearchContacts(...args),
}));

describe("AddressInput debounce behavior", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockSearchContacts.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should not search immediately on input change", () => {
    const onChange = vi.fn();
    const { getByRole } = render(
      <AddressInput label="To" addresses={[]} onChange={onChange} />,
    );

    const input = getByRole("combobox", { name: "To" });
    fireEvent.change(input, { target: { value: "jo" } });

    expect(mockSearchContacts).not.toHaveBeenCalled();
  });

  it("should search after debounce period", async () => {
    const onChange = vi.fn();
    const { getByRole } = render(
      <AddressInput label="To" addresses={[]} onChange={onChange} />,
    );

    const input = getByRole("combobox", { name: "To" });
    fireEvent.change(input, { target: { value: "jo" } });

    await vi.advanceTimersByTimeAsync(250);
    expect(mockSearchContacts).toHaveBeenCalledWith("jo", 5);
  });

  it("should not search when input is too short", async () => {
    const onChange = vi.fn();
    const { getByRole } = render(
      <AddressInput label="To" addresses={[]} onChange={onChange} />,
    );

    const input = getByRole("combobox", { name: "To" });
    fireEvent.change(input, { target: { value: "j" } });

    await vi.advanceTimersByTimeAsync(250);
    expect(mockSearchContacts).not.toHaveBeenCalled();
  });

  it("should debounce rapid keystrokes", async () => {
    const onChange = vi.fn();
    const { getByRole } = render(
      <AddressInput label="To" addresses={[]} onChange={onChange} />,
    );

    const input = getByRole("combobox", { name: "To" });

    fireEvent.change(input, { target: { value: "jo" } });
    await vi.advanceTimersByTimeAsync(100);
    fireEvent.change(input, { target: { value: "joh" } });
    await vi.advanceTimersByTimeAsync(100);
    fireEvent.change(input, { target: { value: "john" } });

    expect(mockSearchContacts).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(250);
    expect(mockSearchContacts).toHaveBeenCalledTimes(1);
    expect(mockSearchContacts).toHaveBeenCalledWith("john", 5);
  });
});

function Harness({ initial = [] as string[], onChange = vi.fn() }) {
  const [addresses, setAddresses] = useState(initial);
  return (
    <AddressInput
      label="To"
      addresses={addresses}
      onChange={(next) => {
        onChange(next);
        setAddresses(next);
      }}
    />
  );
}

const contacts = [
  { id: "c1", email: "john@example.com", display_name: "John Doe" },
  { id: "c2", email: "joan@example.com", display_name: null },
];

describe("AddressInput recipients", () => {
  beforeEach(() => {
    mockSearchContacts.mockReset();
    mockSearchContacts.mockResolvedValue([]);
  });

  const input = () => screen.getByRole("combobox", { name: "To" });

  it.each(["Enter", "Tab", ","])("adds the typed address on %s", (key) => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.change(input(), { target: { value: "a@b.com" } });
    fireEvent.keyDown(input(), { key });
    expect(onChange).toHaveBeenLastCalledWith(["a@b.com"]);
    expect(screen.getByRole("button", { name: "Remove a@b.com" })).toBeInTheDocument();
    expect(input()).toHaveValue("");
  });

  it("adds the typed address on blur", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.change(input(), { target: { value: "a@b.com" } });
    fireEvent.blur(input());
    expect(onChange).toHaveBeenLastCalledWith(["a@b.com"]);
  });

  it("ignores duplicates", () => {
    const onChange = vi.fn();
    render(<Harness initial={["a@b.com"]} onChange={onChange} />);
    fireEvent.change(input(), { target: { value: "a@b.com" } });
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getAllByRole("button", { name: "Remove a@b.com" })).toHaveLength(1);
  });

  it("removes the last address with Backspace in an empty input", () => {
    const onChange = vi.fn();
    render(<Harness initial={["a@b.com", "c@d.com"]} onChange={onChange} />);
    input().focus();
    fireEvent.keyDown(input(), { key: "Backspace" });
    expect(onChange).toHaveBeenLastCalledWith(["a@b.com"]);
    expect(screen.queryByRole("button", { name: "Remove c@d.com" })).not.toBeInTheDocument();
  });

  it("removes an address with its remove button", () => {
    const onChange = vi.fn();
    render(<Harness initial={["a@b.com", "c@d.com"]} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove a@b.com" }));
    expect(onChange).toHaveBeenLastCalledWith(["c@d.com"]);
  });

  it("suggests contacts in ranked order and adds the chosen one", async () => {
    mockSearchContacts.mockResolvedValue(contacts);
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    input().focus();
    fireEvent.change(input(), { target: { value: "jo" } });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      "John Doejohn@example.com",
      "joan@example.com",
    ]);
    fireEvent.click(screen.getByRole("option", { name: /John Doe/ }));
    await act(async () => {});
    expect(onChange).toHaveBeenLastCalledWith(["john@example.com"]);
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
  });

  it("adds the highlighted suggestion with Enter", async () => {
    mockSearchContacts.mockResolvedValue(contacts);
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    input().focus();
    fireEvent.change(input(), { target: { value: "jo" } });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    fireEvent.keyDown(input(), { key: "ArrowDown" });
    await act(async () => {});
    fireEvent.keyDown(input(), { key: "Enter" });
    await act(async () => {});
    expect(onChange).toHaveBeenLastCalledWith(["joan@example.com"]);
  });
});
