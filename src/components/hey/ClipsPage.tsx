import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Scissors, Clipboard, Trash2, Check } from "lucide-react";
import { PageShell } from "./PageShell";
import { IconButton } from "../ui/IconButton";
import { EmptyState } from "../ui/EmptyState";
import { deleteClip, getClips, type DbClip } from "@/services/db/clips";
import { peekThread } from "@/stores/threadPeekStore";
import { queryKeys } from "@/services/query/keys";

const NO_CLIPS: DbClip[] = [];

/** Text saved out of emails: codes, addresses, anything worth keeping at hand. */
export function ClipsPage() {
  const queryClient = useQueryClient();
  // Saving a clip announces itself as an extras change, which refreshes this query.
  const { data: clips = NO_CLIPS, isPending } = useQuery({ queryKey: queryKeys.hey.clips(), queryFn: getClips });
  const loaded = !isPending;
  const [copied, setCopied] = useState<string | null>(null);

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
        <ul className="mx-auto w-full max-w-3xl px-6 py-2 divide-y divide-border-secondary">
          {clips.map((clip) => (
            <li key={clip.id} className="group/clip py-3">
              <p className="whitespace-pre-wrap break-words text-[13px] leading-[1.45] text-text-primary select-text">{clip.text}</p>
              <div className="mt-1.5 flex items-center gap-1">
                <button
                  type="button"
                  disabled={clip.subject === null}
                  onClick={() => peekThread(clip.account_id, clip.thread_id)}
                  className="flex-1 min-w-0 truncate text-left text-[12px] text-text-secondary hover:text-accent disabled:text-text-tertiary"
                >
                  {clip.subject ?? "Source email no longer available"}
                </button>
                <span className="text-[11px] tabular-nums text-text-tertiary">{new Date(clip.created_at * 1000).toLocaleDateString()}</span>
                <IconButton
                  label={copied === clip.id ? "Copied" : "Copy"}
                  icon={copied === clip.id ? <Check className="size-4" /> : <Clipboard className="size-4" />}
                  size="xs"
                  className="opacity-0 transition-opacity duration-150 group-hover/clip:opacity-100 focus-visible:opacity-100"
                  onClick={() => copy(clip)}
                />
                <IconButton
                  label="Delete clip"
                  icon={<Trash2 className="size-4" />}
                  size="xs"
                  className="opacity-0 transition-opacity duration-150 group-hover/clip:opacity-100 focus-visible:opacity-100"
                  onClick={async () => {
                    queryClient.setQueryData<DbClip[]>(queryKeys.hey.clips(), (list) => list?.filter((c) => c.id !== clip.id));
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
