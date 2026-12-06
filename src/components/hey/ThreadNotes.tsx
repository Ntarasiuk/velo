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
    <section aria-label="Notes to self" className="mx-auto w-full max-w-[880px] px-8 pt-2">
      <div className="rounded-lg bg-warning/[0.07] px-3 py-2.5">
      <ul className="space-y-1.5">
        {notes.map((note) => (
          <li key={note.id} className="group/note flex items-start gap-2 text-[12px] leading-[1.5] text-text-primary">
            <NotebookPen size={13} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
            <p className="flex-1 min-w-0 whitespace-pre-wrap break-words select-text">{note.body}</p>
            <span className="shrink-0 text-[11px] text-text-tertiary tabular-nums">{new Date(note.created_at * 1000).toLocaleDateString()}</span>
            <IconButton
              label="Delete note"
              icon={<Trash2 className="size-3.5" />}
              size="xs"
              className="-my-0.5 opacity-0 transition-opacity duration-150 ease-out group-hover/note:opacity-100 focus-visible:opacity-100 hover:text-danger!"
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
          className={`${notes.length > 0 ? "mt-2" : ""} h-7 w-full rounded-md border-0 bg-bg-primary/70 px-2.5 text-[12px] text-text-primary outline-none placeholder:text-text-tertiary focus:ring-2 focus:ring-accent/40`}
        />
      )}
      </div>
    </section>
  );
}
