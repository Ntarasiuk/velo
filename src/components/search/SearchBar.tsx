import { useState, useRef, useCallback } from "react";
import { searchMessages } from "@/services/db/search";
import { useAccountStore } from "@/stores/accountStore";
import { useThreadStore } from "@/stores/threadStore";
import { useSmartFolderStore } from "@/stores/smartFolderStore";
import { InputDialog } from "@/components/ui/InputDialog";
import { TextField } from "@/components/ui/TextField";
import { IconButton } from "@/components/ui/IconButton";
import { Search, X, FolderPlus } from "lucide-react";

export function SearchBar() {
  const searchQuery = useThreadStore((s) => s.searchQuery);
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [showSaveModal, setShowSaveModal] = useState(false);

  const handleSaveAsSmartFolder = useCallback(() => {
    if (useThreadStore.getState().searchQuery.trim().length < 2) return;
    setShowSaveModal(true);
  }, []);

  const handleChange = useCallback(
    (value: string) => {
      const { setSearch } = useThreadStore.getState();
      setSearch(value, useThreadStore.getState().searchThreadIds);

      if (debounceRef.current) clearTimeout(debounceRef.current);

      if (value.trim().length < 2) {
        setSearch(value, null);
        return;
      }

      debounceRef.current = setTimeout(async () => {
        try {
          const { unifiedInbox, accounts } = useAccountStore.getState();
          const allAccounts = unifiedInbox && accounts.length > 1;
          const hits = await searchMessages(value, allAccounts ? undefined : activeAccountId ?? undefined, 100);
          const threadIds = new Set(hits.map((h) => h.thread_id));
          useThreadStore.getState().setSearch(value, threadIds);
        } catch {
          useThreadStore.getState().setSearch(value, null);
        }
      }, 200);
    },
    [activeAccountId],
  );

  const handleClear = useCallback(() => {
    useThreadStore.getState().clearSearch();
    inputRef.current?.focus();
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      useThreadStore.getState().clearSearch();
      inputRef.current?.blur();
    }
  };

  return (
    <div className="relative">
      <Search
        size={14}
        className="absolute left-2.5 top-1/2 -translate-y-1/2 z-10 text-text-tertiary pointer-events-none"
      />
      <TextField
        ref={inputRef}
        type="text"
        aria-label="Search mail"
        value={searchQuery}
        onChange={(e) => handleChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Search... (from: to: has:attachment)"
        inputClassName="pl-8 pr-16"
      />
      {searchQuery && (
        <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
          {searchQuery.trim().length >= 2 && (
            <IconButton
              label="Save as Smart Folder"
              icon={<FolderPlus />}
              size="xs"
              onClick={handleSaveAsSmartFolder}
            />
          )}
          <IconButton label="Clear search" icon={<X />} size="xs" onClick={handleClear} />
        </div>
      )}
      <InputDialog
        isOpen={showSaveModal}
        onClose={() => setShowSaveModal(false)}
        onSubmit={(values) => {
          useSmartFolderStore.getState().createFolder(values.name!.trim(), useThreadStore.getState().searchQuery.trim(), activeAccountId ?? undefined);
        }}
        title="Save as Smart Folder"
        fields={[
          { key: "name", label: "Name", defaultValue: searchQuery.trim() },
        ]}
        submitLabel="Save"
      />
    </div>
  );
}
