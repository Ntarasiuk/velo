import { batch, createStore } from "./createStore";
import type { Thread } from "./threadStore";
import { useAccountStore } from "./accountStore";
import { getThreadsByIds } from "@/services/db/threads";
import { mapDbThreads } from "@/services/threadMapper";

interface ThreadPeekState {
  thread: Thread | null;
  close: () => void;
}

export const useThreadPeekStore = createStore<ThreadPeekState>((set) => ({
  thread: null,
  close: () => set({ thread: null }),
}));

/** Load one thread from the local store, whatever list is on screen. */
export async function loadThread(accountId: string, threadId: string): Promise<Thread | null> {
  const rows = await getThreadsByIds([threadId], accountId);
  const [thread] = await mapDbThreads(rows.filter((r) => r.id === threadId));
  return thread ?? null;
}

/** Open a thread in a dialog from a page that has no reading pane (Clips, Workflows, Screener). */
export async function peekThread(accountId: string, threadId: string): Promise<void> {
  const thread = await loadThread(accountId, threadId);
  if (!thread) return;
  // Thread actions work on the active account.
  batch(() => {
    useAccountStore.getState().setActiveAccount(accountId);
    useThreadPeekStore.setState({ thread });
  });
}
