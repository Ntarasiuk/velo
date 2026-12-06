import { Archive, Mail, MailOpen, Pin, PinOff, Trash2, UserSearch } from "lucide-react";
import { openSenderMail } from "@/services/senderMail";
import { IconButton } from "../ui/IconButton";
import type { Thread } from "@/stores/threadStore";
import { archiveThread, markThreadRead, trashThread } from "@/services/emailActions";
import { setThreadsPinned } from "@/services/threads/threadActions";
import { useShortcutLabel } from "@/hooks/useShortcutLabel";

const togglePin = (thread: Thread) => setThreadsPinned([thread], !thread.isPinned);

/** Row actions shown while a thread row is hovered or focused. Mounted for that one row only. */
export function ThreadQuickActions({ thread, selected }: { thread: Thread; selected?: boolean }) {
  const inTrash = thread.labelIds.includes("TRASH");
  const inInbox = thread.labelIds.includes("INBOX");
  const shortcutLabel = useShortcutLabel();
  // Sits over the row's right side in the row's own fill, so text fades under it.
  const button = selected
    ? "text-white/80! hover:text-white! hover:bg-white/15!"
    : "text-text-secondary! hover:text-text-primary! hover:bg-black/5! dark:hover:bg-white/10!";
  return (
    <div
      className={`absolute inset-y-0 right-0 flex items-center gap-0.5 pl-8 pr-3 animate-[fadeIn_140ms_ease-out] ${
        selected
          ? "bg-linear-to-r from-transparent to-accent to-[28px]"
          : // Opaque list surface under the translucent hover tint, so row text doesn't show through.
            "bg-[linear-gradient(to_right,transparent,var(--color-bg-hover)_28px),linear-gradient(to_right,transparent,var(--color-bg-primary)_28px)]"
      }`}
    >
      {inInbox && (
        <IconButton
          label="Archive"
          shortcut={shortcutLabel("action.archive")}
          icon={<Archive className="size-4" />}
          className={button}
          onClick={() => void archiveThread(thread.accountId, thread.id, [])}
        />
      )}
      {!inTrash && (
        <IconButton
          label="Delete"
          shortcut={shortcutLabel("action.delete")}
          icon={<Trash2 className="size-4" />}
          className={button}
          onClick={() => void trashThread(thread.accountId, thread.id, [])}
        />
      )}
      <IconButton
        label={thread.isRead ? "Mark as unread" : "Mark as read"}
        icon={thread.isRead ? <Mail className="size-4" /> : <MailOpen className="size-4" />}
        className={button}
        onClick={() => void markThreadRead(thread.accountId, thread.id, [], !thread.isRead)}
      />
      {thread.fromAddress && (
        <IconButton
          label="All mail from this sender"
          icon={<UserSearch className="size-4" />}
          className={button}
          onClick={() => openSenderMail(thread.fromAddress!, thread.fromName)}
        />
      )}
      <IconButton
        label={thread.isPinned ? "Unpin" : "Pin"}
        shortcut={shortcutLabel("action.pin")}
        icon={thread.isPinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
        className={button}
        onClick={() => void togglePin(thread)}
      />
    </div>
  );
}
