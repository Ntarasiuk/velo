import { describe, it, expect, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { batch, createStore, shallow } from "./createStore";

interface CounterState {
  a: number;
  b: number;
  list: number[];
  incA: () => void;
  incB: () => void;
  touch: () => void;
}

function makeStore() {
  return createStore<CounterState>((set, get) => ({
    a: 0,
    b: 0,
    list: [],
    incA: () => set((s) => ({ a: s.a + 1 })),
    incB: () => set({ b: get().b + 1 }),
    // Updater returning the current state is a no-op.
    touch: () => set((s) => s),
  }));
}

describe("createStore", () => {
  it("getState returns state with actions; setState shallow-merges", () => {
    const useStore = makeStore();
    expect(useStore.getState().a).toBe(0);
    useStore.getState().incA();
    useStore.setState({ b: 5 });
    useStore.setState((s) => ({ list: [...s.list, s.a] }));
    const s = useStore.getState();
    expect(s).toMatchObject({ a: 1, b: 5, list: [1] });
    expect(typeof s.incA).toBe("function");
  });

  it("subscribe gets new and previous state, and stops after unsubscribe", () => {
    const useStore = makeStore();
    const listener = vi.fn();
    const unsubscribe = useStore.subscribe(listener);
    useStore.getState().incA();
    expect(listener).toHaveBeenCalledTimes(1);
    const [next, prev] = listener.mock.calls[0];
    expect(prev.a).toBe(0);
    expect(next.a).toBe(1);

    useStore.getState().incB();
    expect(listener.mock.calls[1][1].b).toBe(0);
    expect(listener.mock.calls[1][0].b).toBe(1);

    unsubscribe();
    useStore.getState().incA();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("no-op updates do not notify", () => {
    const useStore = makeStore();
    const listener = vi.fn();
    useStore.subscribe(listener);
    const before = useStore.getState();
    useStore.getState().touch();
    expect(useStore.getState()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("batch notifies once with the final state", () => {
    const useStore = makeStore();
    const listener = vi.fn();
    useStore.subscribe(listener);
    batch(() => {
      useStore.getState().incA();
      useStore.getState().incA();
      expect(useStore.getState().a).toBe(2);
    });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].a).toBe(2);
    expect(listener.mock.calls[0][1].a).toBe(0);
  });

  it("a listener may update the store it listens to", () => {
    const useStore = makeStore();
    useStore.subscribe((s) => {
      if (s.a === 1) useStore.getState().incB();
    });
    useStore.getState().incA();
    expect(useStore.getState()).toMatchObject({ a: 1, b: 1 });
  });

  it("re-renders a component only when its selected slice changes", () => {
    const useStore = makeStore();
    let renders = 0;
    function A() {
      renders++;
      const a = useStore((s) => s.a);
      return <span data-testid="a">{a}</span>;
    }
    const { getByTestId } = render(<A />);
    expect(renders).toBe(1);

    act(() => useStore.getState().incB());
    expect(renders).toBe(1);

    act(() => useStore.getState().incA());
    expect(renders).toBe(2);
    expect(getByTestId("a").textContent).toBe("1");

    act(() => useStore.getState().touch());
    expect(renders).toBe(2);
  });

  it("uses the equality function for selectors that build new values", () => {
    const useStore = makeStore();
    let renders = 0;
    function L() {
      renders++;
      const [a, n] = useStore((s) => [s.a, s.list.length] as const, shallow);
      return <span>{a + n}</span>;
    }
    render(<L />);
    expect(renders).toBe(1);

    act(() => useStore.getState().incB());
    expect(renders).toBe(1);

    act(() => useStore.setState({ list: [1] }));
    expect(renders).toBe(2);
  });
});
