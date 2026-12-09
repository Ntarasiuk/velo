import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import { useUIStore } from "@/stores/uiStore";
import { ListThread } from "./ListThread";

const navigateBack = vi.fn();
vi.mock("@/router/navigate", () => ({ navigateBack: () => navigateBack() }));
vi.mock("./ThreadView", () => ({ ThreadView: () => <p data-testid="body">body</p> }));
vi.mock("./ThreadCard", () => ({ ThreadCard: () => <button type="button">row</button> }));

const thread = { id: "t1" } as never;

function click(el: Element) {
  fireEvent.pointerDown(el, { button: 0 });
  fireEvent.click(el);
}

describe("ListThread open inline", () => {
  beforeEach(() => {
    navigateBack.mockClear();
    useUIStore.setState({ readingPanePosition: "hidden" });
  });

  function setup() {
    return render(
      <div>
        <p data-testid="gap">gap</p>
        <button type="button" data-testid="other">other</button>
        <ListThread thread={thread} isSelected onClick={() => {}} />
      </div>,
    );
  }

  it("collapses on a click outside it that lands on nothing else", () => {
    const { getByTestId } = setup();
    click(getByTestId("gap"));
    expect(navigateBack).toHaveBeenCalledTimes(1);
  });

  it("stays open for clicks inside it, on controls, or drags that start inside", () => {
    const { getByTestId } = setup();
    click(getByTestId("body"));
    click(getByTestId("other"));
    fireEvent.pointerDown(getByTestId("body"), { button: 0 });
    fireEvent.click(getByTestId("gap"));
    expect(navigateBack).not.toHaveBeenCalled();
  });

  it("does nothing with the reading pane on", () => {
    useUIStore.setState({ readingPanePosition: "right" });
    const { getByTestId } = setup();
    click(getByTestId("gap"));
    expect(navigateBack).not.toHaveBeenCalled();
  });
});
