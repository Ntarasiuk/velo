import { useState, useRef, useCallback, useMemo } from "react";
import { useDebouncer } from "@tanstack/react-pacer";
import {
  Combobox,
  ComboboxChip,
  ComboboxChipRemove,
  ComboboxChips,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxValue,
} from "@ui-sdk/react/combobox";
import { X } from "lucide-react";
import { POPUP_SURFACE } from "@/components/ui/Menu";
import { cx } from "@/components/ui/utils";
import { searchContacts, type DbContact } from "@/services/db/contacts";

interface AddressInputProps {
  label: string;
  addresses: string[];
  onChange: (addresses: string[]) => void;
  placeholder?: string;
}

const identity = (value: unknown) => String(value);

export function AddressInput({
  label,
  addresses,
  onChange,
  placeholder = "Add recipients...",
}: AddressInputProps) {
  const [inputValue, setInputValue] = useState("");
  const [suggestions, setSuggestions] = useState<DbContact[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const highlightedRef = useRef<string | null>(null);
  // Look up contacts 200ms after typing stops; cancelled on unmount.
  const { maybeExecute: scheduleLookup, cancel: cancelLookup } = useDebouncer(
    async (value: string) => {
      const results = await searchContacts(value, 5);
      setSuggestions(results);
      setShowSuggestions(results.length > 0);
    },
    { wait: 200 },
  );

  const handleInputChange = useCallback((value: string) => {
    setInputValue(value);
    if (value.length >= 2) {
      scheduleLookup(value);
    } else {
      cancelLookup();
      setSuggestions([]);
      setShowSuggestions(false);
    }
  }, [scheduleLookup, cancelLookup]);

  const addAddress = useCallback(
    (address: string) => {
      const trimmed = address.trim();
      if (trimmed && !addresses.includes(trimmed)) {
        onChange([...addresses, trimmed]);
      }
      cancelLookup();
      setInputValue("");
      setSuggestions([]);
      setShowSuggestions(false);
    },
    [addresses, onChange, cancelLookup],
  );

  const handleValueChange = useCallback(
    (next: unknown) => {
      onChange(next as string[]);
      setSuggestions([]);
      setShowSuggestions(false);
    },
    [onChange],
  );

  const handleOpenChange = useCallback((open: boolean) => {
    if (!open) setShowSuggestions(false);
  }, []);

  const handleHighlight = useCallback((value: unknown) => {
    highlightedRef.current = value == null ? null : String(value);
  }, []);

  // Chosen suggestions are left to the combobox's own Enter; everything else commits the typed text.
  const visibleSuggestions = useMemo(
    () => suggestions.filter((contact) => !addresses.includes(contact.email)),
    [suggestions, addresses],
  );
  const open = showSuggestions && visibleSuggestions.length > 0;
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== "Tab" && e.key !== ",") return;
    if (e.ctrlKey || e.metaKey) return;
    const highlighted = open ? highlightedRef.current : null;
    if (e.key === "Enter" && highlighted) return;
    e.preventDefault();
    if (highlighted) addAddress(highlighted);
    else if (inputValue.trim()) addAddress(inputValue);
  };

  return (
    <Combobox
      multiple
      value={addresses}
      onValueChange={handleValueChange}
      query={inputValue}
      onQueryChange={handleInputChange}
      open={open}
      onOpenChange={handleOpenChange}
      onHighlight={handleHighlight}
      filter={false}
      itemToLabel={identity}
    >
      <div className="flex items-start gap-2">
        <ComboboxLabel className="inline-flex h-9 w-14 shrink-0 items-center justify-end pr-0.5 text-[12px] font-normal text-text-tertiary">
          {label}
        </ComboboxLabel>
        <ComboboxChips className="flex-1 flex flex-wrap items-center gap-1 min-h-9 py-1.5 min-w-0 px-0 border-0 bg-transparent shadow-none focus-within:ring-0">
          <ComboboxValue>
            {(state) =>
              (state.value as string[]).map((addr) => (
                <ComboboxChip
                  key={addr}
                  value={addr}
                  className="inline-flex items-center gap-1 h-[22px] bg-accent/10 text-accent text-[13px] pl-2 pr-1.5 rounded-md border-0"
                >
                  {addr}
                  <ComboboxChipRemove
                    aria-label={`Remove ${addr}`}
                    className="size-4 p-0 inline-flex items-center justify-center rounded-sm border-0 bg-transparent text-current opacity-60 transition-opacity hover:opacity-100"
                  >
                    <X className="size-2.5" aria-hidden="true" />
                  </ComboboxChipRemove>
                </ComboboxChip>
              ))
            }
          </ComboboxValue>
          <ComboboxInput
            onKeyDown={handleKeyDown}
            onBlur={() => {
              if (inputValue.trim()) addAddress(inputValue);
            }}
            placeholder={addresses.length === 0 ? placeholder : ""}
            className="flex-1 min-w-[120px] h-6 p-0 border-0 bg-transparent text-[13px] text-text-primary outline-none shadow-none placeholder:text-text-tertiary"
          />
        </ComboboxChips>
      </div>
      <ComboboxContent sideOffset={4} align="start" className={cx(POPUP_SURFACE, "rounded-lg p-1 min-w-64")}>
        <ComboboxList>
          {visibleSuggestions.map((contact) => (
              <ComboboxItem
                key={contact.id}
                value={contact.email}
                label={contact.display_name ?? contact.email}
                className="group/item flex-col items-start justify-center gap-0 rounded-[5px] px-2 py-1 text-[13px] leading-tight data-highlighted:bg-accent data-highlighted:text-white"
              >
                <span className="text-text-primary group-data-highlighted/item:text-white">
                  {contact.display_name ?? contact.email}
                </span>
                {contact.display_name && (
                  <span className="text-[12px] text-text-tertiary group-data-highlighted/item:text-white/70">{contact.email}</span>
                )}
              </ComboboxItem>
            ))}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
