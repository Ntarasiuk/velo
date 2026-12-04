import { createStore } from "./createStore";
import { setSetting } from "../services/db/settings";

export interface Account {
  id: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  isActive: boolean;
  provider?: string;
}

interface AccountState {
  accounts: Account[];
  activeAccountId: string | null;
  /** Show mail from every account in one list. */
  unifiedInbox: boolean;
  setUnifiedInbox: (unified: boolean) => void;
  setAccounts: (accounts: Account[], restoredId?: string | null) => void;
  setActiveAccount: (id: string) => void;
  addAccount: (account: Account) => void;
  removeAccount: (id: string) => void;
}

export const useAccountStore = createStore<AccountState>((set) => ({
  accounts: [],
  activeAccountId: null,
  unifiedInbox: false,

  setUnifiedInbox: (unifiedInbox) => {
    setSetting("unified_inbox", unifiedInbox ? "true" : "false").catch(() => {});
    set({ unifiedInbox });
  },

  setAccounts: (accounts, restoredId) => {
    const activeId = (restoredId && accounts.some((a) => a.id === restoredId))
      ? restoredId
      : accounts[0]?.id ?? null;
    set({ accounts, activeAccountId: activeId });
  },

  setActiveAccount: (activeAccountId) => {
    if (useAccountStore.getState().activeAccountId === activeAccountId) return;
    setSetting("active_account_id", activeAccountId).catch(() => {});
    set({ activeAccountId });
  },

  addAccount: (account) =>
    set((state) => ({
      accounts: [...state.accounts, account],
      activeAccountId: state.activeAccountId ?? account.id,
    })),

  removeAccount: (id) =>
    set((state) => {
      const accounts = state.accounts.filter((a) => a.id !== id);
      return {
        accounts,
        activeAccountId:
          state.activeAccountId === id
            ? (accounts[0]?.id ?? null)
            : state.activeAccountId,
      };
    }),
}));
