import { useState, useEffect, useCallback } from "react";
import { Trash2, Pencil } from "lucide-react";
import { useAccountStore } from "@/stores/accountStore";
import {
  getSmartFolders,
  insertSmartFolder,
  updateSmartFolder,
  deleteSmartFolder,
  type DbSmartFolder,
} from "@/services/db/smartFolders";
import { useSmartFolderStore } from "@/stores/smartFolderStore";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { TextField } from "@/components/ui/TextField";

export function SmartFolderEditor() {
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const reloadStore = useSmartFolderStore((s) => s.loadFolders);
  const [folders, setFolders] = useState<DbSmartFolder[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  // Form state
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [icon, setIcon] = useState("Search");
  const [color, setColor] = useState("");

  const loadFolders = useCallback(async () => {
    const f = await getSmartFolders(activeAccountId ?? undefined);
    setFolders(f);
  }, [activeAccountId]);

  useEffect(() => {
    loadFolders();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadFolders is stable, only re-run on activeAccountId change
  }, [activeAccountId]);

  const resetForm = useCallback(() => {
    setName("");
    setQuery("");
    setIcon("Search");
    setColor("");
    setEditingId(null);
    setShowForm(false);
  }, []);

  const handleSave = useCallback(async () => {
    if (!name.trim() || !query.trim()) return;

    if (editingId) {
      await updateSmartFolder(editingId, {
        name: name.trim(),
        query: query.trim(),
        icon: icon.trim() || "Search",
        color: color.trim() || undefined,
      });
    } else {
      await insertSmartFolder({
        name: name.trim(),
        query: query.trim(),
        accountId: activeAccountId ?? undefined,
        icon: icon.trim() || "Search",
        color: color.trim() || undefined,
      });
    }

    resetForm();
    await loadFolders();
    await reloadStore(activeAccountId ?? undefined);
  }, [activeAccountId, name, query, icon, color, editingId, resetForm, loadFolders, reloadStore]);

  const handleEdit = useCallback((folder: DbSmartFolder) => {
    setEditingId(folder.id);
    setName(folder.name);
    setQuery(folder.query);
    setIcon(folder.icon);
    setColor(folder.color ?? "");
    setShowForm(true);
  }, []);

  const handleDelete = useCallback(async (id: string) => {
    await deleteSmartFolder(id);
    if (editingId === id) resetForm();
    await loadFolders();
    await reloadStore(activeAccountId ?? undefined);
  }, [editingId, resetForm, loadFolders, reloadStore, activeAccountId]);

  return (
    <div className="space-y-3">
      {folders.map((folder) => (
        <div
          key={folder.id}
          className="flex items-center justify-between -mx-2 px-2 py-1.5 rounded-md transition-colors hover:bg-bg-hover"
        >
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-medium text-text-primary flex items-center gap-2">
              {folder.name}
              {folder.is_default === 1 && (
                <span className="text-[0.625rem] bg-accent/15 text-accent px-1.5 py-0.5 rounded">
                  Default
                </span>
              )}
            </div>
            <div className="text-xs text-text-tertiary truncate">
              {folder.query}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <IconButton
              label="Edit"
              size="xs"
              icon={<Pencil className="size-3.5" />}
              onClick={() => handleEdit(folder)}
            />
            {folder.is_default !== 1 && (
              <IconButton
                label="Delete"
                size="xs"
                icon={<Trash2 className="size-3.5" />}
                onClick={() => handleDelete(folder.id)}
              />
            )}
          </div>
        </div>
      ))}

      {showForm ? (
        <div className="rounded-lg p-3 space-y-3 shadow-[0_0_0_0.5px_var(--color-border-primary)]">
          <TextField
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Folder name"
            aria-label="Folder name"
          />
          <TextField
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search query (e.g. is:unread from:boss)"
            aria-label="Search query"
          />
          <div className="flex gap-3">
            <div className="flex-1">
              <TextField
                label="Icon name"
                type="text"
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
                placeholder="Search"
              />
              <p className="text-[0.625rem] text-text-tertiary mt-0.5">
                Search, MailOpen, Paperclip, Star, FolderSearch, Inbox, Clock, Tag
              </p>
            </div>
            <TextField
              label="Color (optional)"
              type="text"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              placeholder="#6366f1"
              className="flex-1"
            />
          </div>

          <div className="flex items-center gap-2">
            <Button variant="primary" onClick={handleSave} disabled={!name.trim() || !query.trim()}>
              {editingId ? "Update" : "Save"}
            </Button>
            <Button variant="secondary" onClick={resetForm}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" size="xs" onClick={() => setShowForm(true)} className="-ml-2">
          + Add smart folder
        </Button>
      )}
    </div>
  );
}
