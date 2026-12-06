import { useCallback, useMemo } from "react";
import type { SendAsAlias } from "@/services/db/sendAsAliases";
import { Select } from "@/components/ui/Select";

interface FromSelectorProps {
  aliases: SendAsAlias[];
  selectedEmail: string;
  onChange: (alias: SendAsAlias) => void;
}

/**
 * Dropdown for selecting a send-as alias in the composer.
 * Only visible when more than one alias is available.
 */
export function FromSelector({ aliases, selectedEmail, onChange }: FromSelectorProps) {
  const options = useMemo(
    () =>
      aliases.map((alias) => ({
        value: alias.email,
        label: alias.displayName ? `${alias.displayName} <${alias.email}>` : alias.email,
      })),
    [aliases],
  );

  const handleValueChange = useCallback(
    (email: string) => {
      const alias = aliases.find((a) => a.email === email);
      if (alias) onChange(alias);
    },
    [aliases, onChange],
  );

  if (aliases.length <= 1) return null;

  return (
    <div className="flex items-center gap-2">
      <span className="inline-flex h-9 w-14 shrink-0 items-center justify-end pr-0.5 text-[12px] font-normal text-text-tertiary">
        From
      </span>
      <Select
        aria-label="From"
        options={options}
        value={selectedEmail}
        onValueChange={handleValueChange}
        className="flex-1 -ml-2.5 bg-transparent! hover:bg-bg-hover!"
      />
    </div>
  );
}
