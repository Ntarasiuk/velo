import { Search, X } from "lucide-react";
import { TextField } from "@/components/ui/TextField";
import { IconButton } from "@/components/ui/IconButton";

interface HelpSearchBarProps {
  query: string;
  onChange: (query: string) => void;
}

export function HelpSearchBar({ query, onChange }: HelpSearchBarProps) {
  return (
    <div className="relative mb-5">
      <Search
        size={15}
        className="absolute left-3 top-1/2 -translate-y-1/2 z-10 text-text-tertiary pointer-events-none"
      />
      <TextField
        type="text"
        size="md"
        aria-label="Search help topics"
        value={query}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search help topics..."
        inputClassName="pl-9 pr-9"
      />
      {query && (
        <IconButton
          label="Clear search"
          icon={<X />}
          size="xs"
          onClick={() => onChange("")}
          className="absolute right-1.5 top-1/2 -translate-y-1/2"
        />
      )}
    </div>
  );
}
