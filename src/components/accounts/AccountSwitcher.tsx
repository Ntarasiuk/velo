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
      <div className="px-2 pt-1 pb-2">
        <button
          type="button"
          onClick={onAddAccount}
          className={`flex items-center w-full h-9 rounded-md px-1.5 text-[13px] text-text-secondary hover:bg-sidebar-hover hover:text-text-primary transition-colors ${
            collapsed ? "justify-center" : "gap-2"
          }`}
        >
          <div className="size-6 rounded-full bg-bg-tertiary flex items-center justify-center shrink-0">
            <UserPlus className="size-3.5 text-text-secondary" />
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
    <div className="px-2 pt-1 pb-2">
      <Menu onAction={handleAction}>
        <UiMenuTrigger
          aria-label={collapsed && triggerLabel ? `Switch account: ${triggerLabel}` : undefined}
          className={`group flex items-center w-full h-10 rounded-md px-1.5 border-0 bg-transparent hover:bg-sidebar-hover data-open:bg-sidebar-hover transition-colors duration-150 ${
            collapsed ? "justify-center" : "gap-2"
          }`}
        >
          {showAll ? (
            <div className="size-7 rounded-full bg-bg-tertiary text-text-secondary flex items-center justify-center shrink-0">
              <Inbox className="size-3.5" />
            </div>
          ) : (
            <ActiveAvatar account={activeAccount} />
          )}
          {!collapsed && activeAccount && (
            <>
              <div className="flex-1 min-w-0 text-left">
                <div className="text-[13px] font-medium text-text-primary truncate leading-4">
                  {triggerLabel}
                </div>
                <div className="text-[11px] text-text-tertiary truncate leading-[14px]">
                  {showAll ? `${accounts.length} accounts` : activeAccount.email}
                </div>
              </div>
              <ChevronDown
                className="size-3 shrink-0 text-text-tertiary group-hover:text-text-secondary transition-[color,transform] duration-200 [transition-timing-function:var(--ease-apple)] group-data-open:rotate-180"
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
              <MenuGroupLabel className="px-2 pt-1 pb-0.5 text-[11px] font-semibold text-text-tertiary tracking-normal">
                Accounts
              </MenuGroupLabel>
            )}
            {accounts.length > 1 && (
              <MenuRadioItem value={ALL_ACCOUNTS} label="All accounts" closeOnSelect className="px-2 py-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="size-6 rounded-full flex items-center justify-center shrink-0 bg-bg-tertiary text-text-secondary">
                    <Inbox className="size-3.5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-medium truncate leading-4">
                      All accounts
                    </div>
                    <div className="text-[11px] opacity-70 truncate leading-[14px]">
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
                <MenuRadioItem key={account.id} value={account.id} label={name} closeOnSelect className="px-2 py-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <AccountAvatarSmall account={account} isActive={isActive} />
                    <div className="flex-1 min-w-0">
                      <div
                        className="text-[13px] font-medium truncate leading-4 flex items-center gap-1.5"
                      >
                        {name}
                        {account.provider === "caldav" && (
                          <Calendar className="size-3 shrink-0 opacity-60" />
                        )}
                      </div>
                      <div className="text-[11px] opacity-70 truncate leading-[14px]">
                        {account.email}
                      </div>
                    </div>
                  </div>
                </MenuRadioItem>
              );
            })}
          </MenuRadioGroup>
          <MenuSeparator className="my-1" />
          <MenuItem value={ADD_ACCOUNT} className="px-2 text-[13px]">
            <div className="flex items-center gap-2">
              <div className="size-6 flex items-center justify-center shrink-0">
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
    <div className="size-7 rounded-full bg-bg-tertiary text-text-secondary flex items-center justify-center shrink-0 text-[12px] font-semibold overflow-hidden">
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
      className={`size-6 rounded-full flex items-center justify-center shrink-0 text-[11px] font-semibold overflow-hidden ${
        isActive ? "bg-text-secondary text-white" : "bg-bg-tertiary text-text-secondary"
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
