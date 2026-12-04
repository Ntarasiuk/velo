import { Store } from "@tanstack/store";
import { useSelector } from "@tanstack/react-store";

export { batch, shallow } from "@tanstack/store";

type Updater<T> = Partial<T> | ((state: T) => Partial<T>);
export type SetState<T> = (update: Updater<T>) => void;
export type GetState<T> = () => T;
type Listener<T> = (state: T, prevState: T) => void;

export interface StoreHook<T> {
  /**
   * Subscribe a component to a slice of the store. It re-renders only when the
   * selected value changes (`Object.is`, or `equal` when given — pass `shallow`
   * for selectors that build a new object/array).
   */
  <S>(selector: (state: T) => S, equal?: (a: S, b: S) => boolean): S;
  getState: GetState<T>;
  /** Shallow-merges into the state. An updater returning the current state is a no-op. */
  setState: SetState<T>;
  /** Called after every change with the new and previous state. Returns an unsubscribe function. */
  subscribe: (listener: Listener<T>) => () => void;
  /** The underlying TanStack store. */
  store: Store<T>;
}

/**
 * A TanStack `Store` with a hook-shaped API: actions live on the state object,
 * components read through `useX(selector)`, and code outside React uses
 * `useX.getState()` / `useX.setState()` / `useX.subscribe()`.
 */
export function createStore<T extends object>(init: (set: SetState<T>, get: GetState<T>) => T): StoreHook<T> {
  // Assigned right after `init` runs; actions only call `set`/`get` later.
  let store: Store<T>;
  const get: GetState<T> = () => store.state;
  const set: SetState<T> = (update) => {
    store.setState((prev) => {
      const next = typeof update === "function" ? update(prev) : update;
      return next === prev ? prev : { ...prev, ...next };
    });
  };
  store = new Store<T>(init(set, get));

  function useBoundStore<S>(selector: (state: T) => S, equal?: (a: S, b: S) => boolean): S {
    return useSelector(store, selector, equal ? { compare: equal } : undefined);
  }

  const subscribe = (listener: Listener<T>) => {
    let prev = store.state;
    const sub = store.subscribe((state) => {
      const prevState = prev;
      prev = state;
      listener(state, prevState);
    });
    return () => sub.unsubscribe();
  };

  return Object.assign(useBoundStore, { getState: get, setState: set, subscribe, store });
}
