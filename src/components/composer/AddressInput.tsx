import { useState, useRef, useCallback, useEffect, useMemo } from "react";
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
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, []);

  const handleInputChange = useCallback((value: string) => {
    setInputValue(value);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (value.length >= 2) {
      searchTimerRef.current = setTimeout(async () => {
        const results = await searchContacts(value, 5);
        setSuggestions(results);
        setShowSuggestions(results.length > 0);
      }, 200);
    } else {
      setSuggestions([]);
      setShowSuggestions(false);
    }
  }, []);

  const addAddress = useCallback(
    (address: string) => {
      const trimmed = address.trim();
      if (trimmed && !addresses.includes(trimmed)) {
        onChange([...addresses, trimmed]);
      }
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
      setInputValue("");
      setSuggestions([]);
      setShowSuggestions(false);
    },
    [addresses, onChange],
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
        <ComboboxLabel className="text-xs font-normal text-text-tertiary pt-3 w-14 shrink-0">
          {label}
        </ComboboxLabel>
        <ComboboxChips className="flex-1 flex flex-wrap items-center gap-1 min-h-10 py-1.5 min-w-0 px-0 border-0 bg-transparent shadow-none">
          <ComboboxValue>
            {(state) =>
              (state.value as string[]).map((addr) => (
                <ComboboxChip
                  key={addr}
                  value={addr}
                  className="inline-flex items-center gap-1 h-auto bg-bg-tertiary text-text-primary text-xs px-2 py-0.5 rounded-full border-0"
                >
                  {addr}
                  <ComboboxChipRemove
                    aria-label={`Remove ${addr}`}
                    className="size-auto p-0 border-0 bg-transparent text-current hover:text-danger"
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
            className="flex-1 min-w-[120px] h-auto p-0 border-0 bg-transparent text-sm text-text-primary outline-none shadow-none placeholder:text-text-tertiary"
          />
        </ComboboxChips>
      </div>
      <ComboboxContent sideOffset={4} align="start" className="py-1 min-w-64">
        <ComboboxList>
          {visibleSuggestions.map((contact) => (
              <ComboboxItem
                key={contact.id}
                value={contact.email}
                label={contact.display_name ?? contact.email}
                className="flex-col items-start gap-0 px-3 py-1.5 text-sm"
              >
                <span className="text-text-primary">
                  {contact.display_name ?? contact.email}
                </span>
                {contact.display_name && (
                  <span className="text-xs text-text-tertiary">{contact.email}</span>
                )}
              </ComboboxItem>
            ))}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
