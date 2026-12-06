import { permanentDeleteThread, trashThread } from "@/services/emailActions";
import { deleteThread as deleteThreadFromDb } from "@/services/db/threads";
import { getDb } from "@/services/db/connection";
import { deleteDraftsForThread } from "@/services/gmail/draftDeletion";
import { getGmailClient } from "@/services/gmail/tokenManager";
import { useThreadStore } from "@/stores/threadStore";

export interface ThreadRef {
  id: string;
  accountId: string;
}

/** Which of these threads are really in Trash (by their own labels, not by the view they're shown in). */
async function inTrash(refs: ThreadRef[]): Promise<Set<string>> {
  const db = await getDb();
  const out = new Set<string>();
  for (const r of refs) {
    const rows = await db.select<{ n: number }[]>(
      "SELECT 1 AS n FROM thread_labels WHERE account_id = $1 AND thread_id = $2 AND label_id = 'TRASH' LIMIT 1",
      [r.accountId, r.id],
    );
    if (rows.length > 0) out.add(`${r.accountId}:${r.id}`);
  }
  return out;
}

async function confirmPermanent(count: number): Promise<boolean> {
  const message = count === 1
    ? "Delete this conversation forever? This can't be undone."
    : `Delete ${count} conversations forever? This can't be undone.`;
  try {
    const { ask } = await import("@tauri-apps/plugin-dialog");
    return await ask(message, { title: "Delete forever", kind: "warning", okLabel: "Delete forever", cancelLabel: "Cancel" });
  } catch {
    return false;
  }
}

/**
 * Delete: drafts view discards drafts; threads already in Trash are deleted forever after a prompt;
 * everything else moves to Trash. Each thread acts on its own account.
 */
export async function deleteThreads(refs: ThreadRef[], view: string | null): Promise<void> {
  if (refs.length === 0) return;

  if (view === "drafts") {
    for (const r of refs) {
      useThreadStore.getState().removeThread(r.id);
      try {
        const client = await getGmailClient(r.accountId);
        await deleteDraftsForThread(client, r.accountId, r.id);
      } catch (err) {
        console.error("Draft delete failed:", err);
      }
    }
    return;
  }

  const trashed = await inTrash(refs);
  const permanent = refs.filter((r) => trashed.has(`${r.accountId}:${r.id}`));
  const toTrash = refs.filter((r) => !trashed.has(`${r.accountId}:${r.id}`));

  for (const r of toTrash) {
    await trashThread(r.accountId, r.id, []);
  }
  if (permanent.length > 0 && await confirmPermanent(permanent.length)) {
    for (const r of permanent) {
      const result = await permanentDeleteThread(r.accountId, r.id, []);
      if (result.success) await deleteThreadFromDb(r.accountId, r.id);
    }
  }
}
