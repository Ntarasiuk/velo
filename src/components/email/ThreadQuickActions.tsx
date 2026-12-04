import { Archive, Mail, MailOpen, Pin, PinOff, Trash2, UserSearch } from "lucide-react";
import { openSenderMail } from "@/services/senderMail";
import { IconButton } from "../ui/IconButton";
import { useThreadStore, type Thread } from "@/stores/threadStore";
import { archiveThread, markThreadRead, trashThread } from "@/services/emailActions";
import { pinThread, unpinThread } from "@/services/db/threads";
import { useShortcutLabel } from "@/hooks/useShortcutLabel";

async function togglePin(thread: Thread) {
  const pinned = !thread.isPinned;
  const { updateThread } = useThreadStore.getState();
  updateThread(thread.id, { isPinned: pinned });
  try {
    await (pinned ? pinThread : unpinThread)(thread.accountId, thread.id);
  } catch {
    updateThread(thread.id, { isPinned: !pinned });
  }
}

/** Row actions shown while a thread row is hovered or focused. Mounted for that one row only. */
export function ThreadQuickActions({ thread, selected }: { thread: Thread; selected?: boolean }) {
  const inTrash = thread.labelIds.includes("TRASH");
  const inInbox = thread.labelIds.includes("INBOX");
  const shortcutLabel = useShortcutLabel();
  return (
    <div
      className={`absolute inset-y-0 right-0 flex items-center gap-0.5 pl-6 pr-2 bg-linear-to-r from-transparent to-20% ${
        selected ? "to-bg-selected" : "to-bg-hover"
      }`}
    >
      {inInbox && (
        <IconButton
          label="Archive"
          shortcut={shortcutLabel("action.archive")}
          icon={<Archive className="size-4" />}
          onClick={() => void archiveThread(thread.accountId, thread.id, [])}
        />
      )}
      {!inTrash && (
        <IconButton
          label="Delete"
          shortcut={shortcutLabel("action.delete")}
          icon={<Trash2 className="size-4" />}
          onClick={() => void trashThread(thread.accountId, thread.id, [])}
        />
      )}
      <IconButton
        label={thread.isRead ? "Mark as unread" : "Mark as read"}
        icon={thread.isRead ? <Mail className="size-4" /> : <MailOpen className="size-4" />}
        onClick={() => void markThreadRead(thread.accountId, thread.id, [], !thread.isRead)}
      />
      {thread.fromAddress && (
        <IconButton
          label="All mail from this sender"
          icon={<UserSearch className="size-4" />}
          onClick={() => openSenderMail(thread.fromAddress!, thread.fromName)}
        />
      )}
      <IconButton
        label={thread.isPinned ? "Unpin" : "Pin"}
        shortcut={shortcutLabel("action.pin")}
        icon={thread.isPinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
        onClick={() => void togglePin(thread)}
      />
    </div>
  );
}
