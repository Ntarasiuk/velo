import { useEffect, useState } from "react";
import { NotebookPen, Trash2 } from "lucide-react";
import { IconButton } from "../ui/IconButton";
import { addThreadNote, deleteThreadNote, getThreadNotes, type DbThreadNote } from "@/services/db/threadNotes";

/** Private notes on a conversation. Stored on this computer only. */
export function ThreadNotes({ accountId, threadId, open }: { accountId: string; threadId: string; open: boolean }) {
  const [notes, setNotes] = useState<DbThreadNote[]>([]);
  const [draft, setDraft] = useState("");

  useEffect(() => {
    let cancelled = false;
    setNotes([]);
    getThreadNotes(accountId, threadId).then((list) => {
      if (!cancelled) setNotes(list);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [accountId, threadId]);

  const add = async () => {
    const body = draft.trim();
    if (!body) return;
    setDraft("");
    const note = await addThreadNote(accountId, threadId, body);
    setNotes((list) => [...list, note]);
  };

  if (!open && notes.length === 0) return null;

  return (
    <section aria-label="Notes to self" className="px-6 py-2.5 border-b border-border-primary bg-warning/5">
      <ul className="space-y-1.5">
        {notes.map((note) => (
          <li key={note.id} className="group/note flex items-start gap-2 text-sm text-text-primary">
            <NotebookPen size={13} className="mt-1 shrink-0 text-warning" aria-hidden="true" />
            <p className="flex-1 min-w-0 whitespace-pre-wrap break-words select-text">{note.body}</p>
            <span className="shrink-0 text-xs text-text-tertiary">{new Date(note.created_at * 1000).toLocaleDateString()}</span>
            <IconButton
              label="Delete note"
              icon={<Trash2 className="size-3.5" />}
              size="xs"
              onClick={async () => {
                setNotes((list) => list.filter((n) => n.id !== note.id));
                await deleteThreadNote(note.id);
              }}
            />
          </li>
        ))}
      </ul>
      {open && (
        <input
          type="text"
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void add();
          }}
          aria-label="Add a note to self"
          placeholder="Note to self — press Enter to save"
          className="mt-1.5 w-full rounded-md border border-border-primary bg-bg-tertiary px-2.5 py-1.5 text-sm text-text-primary outline-none placeholder:text-text-tertiary focus:border-accent"
        />
      )}
    </section>
  );
}
