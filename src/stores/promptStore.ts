import { createStore } from "./createStore";

export interface PromptRequest {
  title: string;
  label: string;
  defaultValue?: string;
  placeholder?: string;
  submitLabel?: string;
  /** Allow submitting an empty value (used to clear a title or note). */
  allowEmpty?: boolean;
  onSubmit: (value: string) => void;
}

interface PromptState {
  request: PromptRequest | null;
  open: (request: PromptRequest) => void;
  close: () => void;
}

/** One text prompt for the whole app, so menus that close can still ask for input. */
export const usePromptStore = createStore<PromptState>((set) => ({
  request: null,
  open: (request) => set({ request }),
  close: () => set({ request: null }),
}));

export const promptText = (request: PromptRequest) => usePromptStore.getState().open(request);
