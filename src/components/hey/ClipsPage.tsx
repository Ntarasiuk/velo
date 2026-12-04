import { useCallback, useEffect, useState } from "react";
import { Scissors, Clipboard, Trash2, Check } from "lucide-react";
import { PageShell } from "./PageShell";
import { IconButton } from "../ui/IconButton";
import { EmptyState } from "../ui/EmptyState";
import { deleteClip, getClips, type DbClip } from "@/services/db/clips";
import { peekThread } from "@/stores/threadPeekStore";
import { EXTRAS_CHANGED } from "@/services/threadExtrasActions";

/** Text saved out of emails: codes, addresses, anything worth keeping at hand. */
export function ClipsPage() {
  const [clips, setClips] = useState<DbClip[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(() => {
    getClips().then(setClips).catch(() => {}).finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    load();
    window.addEventListener(EXTRAS_CHANGED, load);
    return () => window.removeEventListener(EXTRAS_CHANGED, load);
  }, [load]);

  const copy = async (clip: DbClip) => {
    await navigator.clipboard.writeText(clip.text);
    setCopied(clip.id);
    setTimeout(() => setCopied((id) => (id === clip.id ? null : id)), 1500);
  };

  return (
    <PageShell icon={Scissors} title="Clips" count={clips.length}>
      {!loaded ? null : clips.length === 0 ? (
        <EmptyState
          icon={Scissors}
          title="No clips yet"
          subtitle="Select text in an email and choose Save clip to keep it here."
        />
      ) : (
        <ul className="mx-auto w-full max-w-3xl px-4 py-4 space-y-2">
          {clips.map((clip) => (
            <li key={clip.id} className="rounded-lg border border-border-primary bg-bg-secondary px-4 py-3">
              <p className="whitespace-pre-wrap break-words text-sm text-text-primary select-text">{clip.text}</p>
              <div className="mt-2 flex items-center gap-1">
                <button
                  type="button"
                  disabled={clip.subject === null}
                  onClick={() => peekThread(clip.account_id, clip.thread_id)}
                  className="flex-1 min-w-0 truncate text-left text-xs text-accent hover:text-accent-hover disabled:text-text-tertiary"
                >
                  {clip.subject ?? "Source email no longer available"}
                </button>
                <span className="text-xs text-text-tertiary">{new Date(clip.created_at * 1000).toLocaleDateString()}</span>
                <IconButton
                  label={copied === clip.id ? "Copied" : "Copy"}
                  icon={copied === clip.id ? <Check className="size-4" /> : <Clipboard className="size-4" />}
                  size="xs"
                  onClick={() => copy(clip)}
                />
                <IconButton
                  label="Delete clip"
                  icon={<Trash2 className="size-4" />}
                  size="xs"
                  onClick={async () => {
                    setClips((list) => list.filter((c) => c.id !== clip.id));
                    await deleteClip(clip.id);
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
