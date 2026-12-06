import { memo, useState, useEffect, useCallback, useMemo } from "react";
import { Search, Pencil, Trash2, Check, X } from "lucide-react";
import {
  getAllContacts,
  updateContact,
  deleteContact,
  type DbContact,
} from "@/services/db/contacts";
import { IconButton } from "@/components/ui/IconButton";
import { TextField } from "@/components/ui/TextField";

const HOVER_REVEAL = "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity";

export function ContactEditor() {
  const [contacts, setContacts] = useState<DbContact[]>([]);
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");

  const loadContacts = useCallback(async () => {
    const all = await getAllContacts();
    setContacts(all);
  }, []);

  useEffect(() => {
    loadContacts();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadContacts is stable (no deps), run once on mount
  }, []);

  const filtered = useMemo(() => {
    if (!search) return contacts;
    const q = search.toLowerCase();
    return contacts.filter(
      (c) =>
        c.email.toLowerCase().includes(q) ||
        (c.display_name?.toLowerCase().includes(q) ?? false),
    );
  }, [contacts, search]);

  const handleEdit = useCallback((contact: DbContact) => {
    setEditingId(contact.id);
    setEditName(contact.display_name ?? "");
  }, []);

  const handleSaveEdit = async () => {
    if (!editingId) return;
    await updateContact(editingId, editName || null);
    setEditingId(null);
    await loadContacts();
  };

  const handleDelete = useCallback(async (id: string) => {
    await deleteContact(id);
    await loadContacts();
  }, [loadContacts]);

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search
          className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-text-tertiary pointer-events-none z-10"
          aria-hidden="true"
        />
        <TextField
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search contacts..."
          aria-label="Search contacts"
          inputClassName="pl-8"
        />
      </div>

      {filtered.length === 0 ? (
        <p className="text-[13px] text-text-tertiary py-2">
          {search ? "No matching contacts" : "No contacts yet"}
        </p>
      ) : (
        <div className="space-y-1 max-h-[300px] overflow-y-auto">
          {filtered.map((contact) =>
            editingId === contact.id ? (
              <div
                key={contact.id}
                className="flex items-center justify-between py-1.5 px-2 rounded hover:bg-bg-hover group"
              >
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <TextField
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveEdit();
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    className="flex-1 min-w-0"
                    autoFocus
                    placeholder="Display name"
                    aria-label="Display name"
                  />
                  <IconButton
                    label="Save name"
                    size="xs"
                    icon={<Check className="size-3.5 text-success" />}
                    onClick={handleSaveEdit}
                  />
                  <IconButton
                    label="Cancel"
                    size="xs"
                    icon={<X className="size-3.5" />}
                    onClick={() => setEditingId(null)}
                  />
                </div>
              </div>
            ) : (
              <ContactRow key={contact.id} contact={contact} onEdit={handleEdit} onDelete={handleDelete} />
            ),
          )}
        </div>
      )}

      <p className="text-xs text-text-tertiary">
        {contacts.length} contact{contacts.length !== 1 ? "s" : ""} total
      </p>
    </div>
  );
}

const ContactRow = memo(function ContactRow({
  contact,
  onEdit,
  onDelete,
}: {
  contact: DbContact;
  onEdit: (contact: DbContact) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="flex items-center justify-between py-1.5 px-2 rounded hover:bg-bg-hover group">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] text-text-primary truncate">
          {contact.display_name ?? contact.email}
        </div>
        {contact.display_name && (
          <div className="text-xs text-text-tertiary truncate">
            {contact.email}
          </div>
        )}
      </div>
      <div className="flex items-center gap-1">
        <span className="text-xs text-text-tertiary mr-2">
          {contact.frequency}x
        </span>
        <IconButton
          label="Edit name"
          size="xs"
          icon={<Pencil className="size-3.5" />}
          onClick={() => onEdit(contact)}
          className={HOVER_REVEAL}
        />
        <IconButton
          label="Delete contact"
          size="xs"
          icon={<Trash2 className="size-3.5" />}
          onClick={() => onDelete(contact.id)}
          className={HOVER_REVEAL}
        />
      </div>
    </div>
  );
});
