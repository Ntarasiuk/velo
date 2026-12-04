import { useState, useCallback } from "react";
import { MenuTrigger as UiMenuTrigger } from "@ui-sdk/react/menu";
import { useAccountStore, type Account } from "@/stores/accountStore";
import { ChevronDown, Plus, UserPlus, Calendar, Inbox } from "lucide-react";
import {
  Menu,
  MenuContent,
  MenuGroupLabel,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
} from "@/components/ui/Menu";

interface AccountSwitcherProps {
  collapsed: boolean;
  onAddAccount: () => void;
}

const ALL_ACCOUNTS = "__all__";
const ADD_ACCOUNT = "__add__";

export function AccountSwitcher({
  collapsed,
  onAddAccount,
}: AccountSwitcherProps) {
  const accounts = useAccountStore((s) => s.accounts);
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const setActiveAccount = useAccountStore((s) => s.setActiveAccount);
  const unifiedInbox = useAccountStore((s) => s.unifiedInbox);
  const setUnifiedInbox = useAccountStore((s) => s.setUnifiedInbox);
  const showAll = unifiedInbox && accounts.length > 1;

  const activeAccount = accounts.find((a) => a.id === activeAccountId);

  const handleSelect = useCallback(
    (value: string) => {
      if (value === ALL_ACCOUNTS) {
        setUnifiedInbox(true);
      } else {
        setUnifiedInbox(false);
        setActiveAccount(value);
      }
    },
    [setActiveAccount, setUnifiedInbox],
  );

  const handleAction = useCallback(
    (value: string) => {
      if (value === ADD_ACCOUNT) onAddAccount();
    },
    [onAddAccount],
  );

  // No accounts — prompt to add
  if (accounts.length === 0) {
    return (
      <div className="p-3">
        <button
          type="button"
          onClick={onAddAccount}
          className={`flex items-center w-full rounded-lg p-2 text-sm text-sidebar-text/70 hover:bg-sidebar-hover hover:text-sidebar-text transition-colors ${
            collapsed ? "justify-center" : "gap-3"
          }`}
        >
          <div className="w-8 h-8 rounded-full bg-accent/10 flex items-center justify-center shrink-0">
            <UserPlus size={16} className="text-accent" />
          </div>
          {!collapsed && <span className="font-medium">Add Account</span>}
        </button>
      </div>
    );
  }

  const triggerLabel = showAll
    ? "All accounts"
    : activeAccount
      ? activeAccount.displayName || activeAccount.email.split("@")[0]
      : undefined;

  return (
    <div className="p-2">
      <Menu onAction={handleAction}>
        <UiMenuTrigger
          aria-label={collapsed && triggerLabel ? `Switch account: ${triggerLabel}` : undefined}
          className={`group flex items-center w-full h-auto rounded-lg p-1.5 border-0 bg-transparent hover:bg-sidebar-hover data-open:bg-sidebar-hover transition-colors ${
            collapsed ? "justify-center" : "gap-2.5"
          }`}
        >
          {showAll ? (
            <div className="w-8 h-8 rounded-full bg-accent/15 text-accent flex items-center justify-center shrink-0">
              <Inbox size={16} />
            </div>
          ) : (
            <ActiveAvatar account={activeAccount} />
          )}
          {!collapsed && activeAccount && (
            <>
              <div className="flex-1 min-w-0 text-left">
                <div className="text-sm font-medium text-sidebar-text truncate leading-tight">
                  {triggerLabel}
                </div>
                <div className="text-xs text-sidebar-text/50 truncate leading-tight">
                  {showAll ? `${accounts.length} accounts` : activeAccount.email}
                </div>
              </div>
              <ChevronDown
                size={14}
                className="shrink-0 text-sidebar-text/40 transition-transform duration-200 group-data-open:rotate-180"
              />
            </>
          )}
        </UiMenuTrigger>

        <MenuContent
          side={collapsed ? "right" : "bottom"}
          className={collapsed ? "w-64" : "w-(--anchor-width)"}
        >
          <MenuRadioGroup value={showAll ? ALL_ACCOUNTS : (activeAccountId ?? "")} onValueChange={handleSelect}>
            {accounts.length > 1 && (
              <MenuGroupLabel className="px-3 py-1.5 text-[0.625rem] font-medium text-text-tertiary uppercase tracking-wider">
                Accounts
              </MenuGroupLabel>
            )}
            {accounts.length > 1 && (
              <MenuRadioItem value={ALL_ACCOUNTS} label="All accounts" closeOnSelect className="px-3 py-2 data-checked:bg-accent/8">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                      showAll ? "bg-accent text-white" : "bg-accent/12 text-accent"
                    }`}
                  >
                    <Inbox className="size-3.5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className={`text-sm font-medium truncate leading-tight ${showAll ? "text-accent" : ""}`}>
                      All accounts
                    </div>
                    <div className="text-xs text-text-secondary truncate leading-tight">
                      Mail from every account in one list
                    </div>
                  </div>
                </div>
              </MenuRadioItem>
            )}
            {accounts.map((account) => {
              const isActive = !showAll && account.id === activeAccountId;
              const name = account.displayName || account.email.split("@")[0];
              return (
                <MenuRadioItem key={account.id} value={account.id} label={name} closeOnSelect className="px-3 py-2 data-checked:bg-accent/8">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AccountAvatarSmall account={account} isActive={isActive} />
                    <div className="flex-1 min-w-0">
                      <div
                        className={`text-sm font-medium truncate leading-tight flex items-center gap-1.5 ${
                          isActive ? "text-accent" : ""
                        }`}
                      >
                        {name}
                        {account.provider === "caldav" && (
                          <Calendar className="size-3 shrink-0 text-text-tertiary" />
                        )}
                      </div>
                      <div className="text-xs text-text-secondary truncate leading-tight">
                        {account.email}
                      </div>
                    </div>
                  </div>
                </MenuRadioItem>
              );
            })}
          </MenuRadioGroup>
          <MenuSeparator className="my-1" />
          <MenuItem value={ADD_ACCOUNT} className="px-3 py-2 text-sm text-text-secondary">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-bg-tertiary flex items-center justify-center shrink-0">
                <Plus className="size-3.5" />
              </div>
              <span>Add account</span>
            </div>
          </MenuItem>
        </MenuContent>
      </Menu>
    </div>
  );
}

/** The main avatar shown in the trigger — slightly larger */
function ActiveAvatar({ account }: { account: Account | undefined }) {
  const [imgError, setImgError] = useState(false);

  if (!account) return null;

  const initial = (
    account.displayName?.[0] ?? account.email[0] ?? "?"
  ).toUpperCase();
  const showImg = account.avatarUrl && !imgError;

  return (
    <div className="w-8 h-8 rounded-full bg-accent/15 text-accent flex items-center justify-center shrink-0 text-sm font-semibold overflow-hidden">
      {showImg ? (
        <img
          key={account.avatarUrl}
          src={account.avatarUrl!}
          alt={account.email}
          className="w-full h-full object-cover"
          onError={() => setImgError(true)}
        />
      ) : (
        initial
      )}
    </div>
  );
}

/** Smaller avatar used inside the dropdown list */
function AccountAvatarSmall({
  account,
  isActive,
}: {
  account: Account;
  isActive: boolean;
}) {
  const [imgError, setImgError] = useState(false);

  const initial = (
    account.displayName?.[0] ?? account.email[0] ?? "?"
  ).toUpperCase();
  const showImg = account.avatarUrl && !imgError;

  return (
    <div
      className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-semibold overflow-hidden ${
        isActive
          ? "bg-accent text-white"
          : "bg-accent/12 text-accent"
      }`}
    >
      {showImg ? (
        <img
          key={account.avatarUrl}
          src={account.avatarUrl!}
          alt=""
          className="w-full h-full object-cover"
          onError={() => setImgError(true)}
        />
      ) : (
        initial
      )}
    </div>
  );
}
