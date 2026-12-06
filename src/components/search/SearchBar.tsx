import { useState, useRef, useCallback } from "react";
import { useDebouncer } from "@tanstack/react-pacer";
import { searchMessages } from "@/services/db/search";
import { useAccountStore } from "@/stores/accountStore";
import { useThreadStore } from "@/stores/threadStore";
import { useSmartFolderStore } from "@/stores/smartFolderStore";
import { InputDialog } from "@/components/ui/InputDialog";
import { TextField } from "@/components/ui/TextField";
import { IconButton } from "@/components/ui/IconButton";
import { Search, X, FolderPlus, Sparkles, LoaderCircle } from "lucide-react";
import { looksLikeNaturalLanguage, toSearchQuery } from "@/services/ai/naturalSearch";

export function SearchBar() {
  const searchQuery = useThreadStore((s) => s.searchQuery);
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [showSaveModal, setShowSaveModal] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);

  const handleSaveAsSmartFolder = useCallback(() => {
    if (useThreadStore.getState().searchQuery.trim().length < 2) return;
    setShowSaveModal(true);
  }, []);

  const runSearch = useCallback(
    async (value: string, limit: number) => {
      const { unifiedInbox, accounts } = useAccountStore.getState();
      const allAccounts = unifiedInbox && accounts.length > 1;
      const hits = await searchMessages(value, allAccounts ? undefined : activeAccountId ?? undefined, limit, true);
      useThreadStore.getState().setSearch(value, new Set(hits.map((h) => h.thread_id)));
    },
    [activeAccountId],
  );

  // Search 200ms after typing stops. Reads no debouncer state, so typing never re-renders through it.
  const searchDebouncer = useDebouncer(
    async (value: string) => {
      try {
        await runSearch(value, 2000);
      } catch {
        useThreadStore.getState().setSearch(value, null);
      }
    },
    { wait: 200 },
  );
  const { cancel: cancelSearch, maybeExecute: scheduleSearch } = searchDebouncer;

  /** Have the AI turn what was typed into a query, show it in the box, and run it. */
  const askAi = useCallback(async () => {
    const request = useThreadStore.getState().searchQuery.trim();
    if (request.length < 2 || aiBusy) return;
    cancelSearch();
    setAiBusy(true);
    setAiNote(null);
    try {
      const query = await toSearchQuery(request);
      await runSearch(query, 2000);
      setAiNote(`Searched for: ${request}`);
    } catch {
      setAiNote("AI search is unavailable; showing a plain text search.");
      await runSearch(request, 100).catch(() => {});
    } finally {
      setAiBusy(false);
    }
  }, [aiBusy, runSearch, cancelSearch]);

  const handleChange = useCallback(
    (value: string) => {
      setAiNote(null);
      const { setSearch } = useThreadStore.getState();
      setSearch(value, useThreadStore.getState().searchThreadIds);

      if (value.trim().length < 2) {
        cancelSearch();
        setSearch(value, null);
        return;
      }

      scheduleSearch(value);
    },
    [cancelSearch, scheduleSearch],
  );

  const handleClear = useCallback(() => {
    cancelSearch();
    setAiNote(null);
    useThreadStore.getState().clearSearch();
    inputRef.current?.focus();
  }, [cancelSearch]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      cancelSearch();
      setAiNote(null);
      useThreadStore.getState().clearSearch();
      inputRef.current?.blur();
    } else if (e.key === "Enter" && looksLikeNaturalLanguage(searchQuery)) {
      e.preventDefault();
      void askAi();
    }
  };

  return (
    <div className="relative">
      <Search
        size={13}
        strokeWidth={2.25}
        className="absolute left-2 top-1/2 -translate-y-1/2 z-10 text-text-tertiary pointer-events-none"
      />
      <TextField
        ref={inputRef}
        type="text"
        aria-label="Search mail"
        value={searchQuery}
        onChange={(e) => handleChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Search, or describe what you're looking for"
        inputClassName="h-7! py-0! pl-7! pr-24 text-[13px]! border-0! rounded-md transition-shadow duration-150 focus:ring-2 focus:ring-accent/40"
        aria-busy={aiBusy}
      />
      {searchQuery && (
        <div className="absolute right-0.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
          {searchQuery.trim().length >= 2 && (
            <IconButton
              label="Search with AI"
              shortcut="Enter"
              icon={aiBusy ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
              size="xs"
              disabled={aiBusy}
              onClick={() => void askAi()}
            />
          )}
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
      {aiNote && (
        <div role="status" className="absolute left-0 right-0 top-full z-10 mt-1 truncate rounded-lg bg-bg-popup backdrop-blur-xl shadow-[var(--glass-shadow-elevated)] px-2.5 py-1 text-[11px] text-text-secondary">
          {aiNote}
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
