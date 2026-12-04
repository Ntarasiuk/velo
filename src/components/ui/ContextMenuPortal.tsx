import { useState, useEffect } from "react";
import { CornerUpLeft, SquareStack, PencilLine, StickyNote, BellPlus, GitMerge, Split, Group, Kanban } from "lucide-react";
import { promptText } from "@/stores/promptStore";
import { renameThread, setStickyNote, setThreadNotify, setPile, setStage, mergeThreads, unmergeThread, EXTRAS_CHANGED } from "@/services/threadExtrasActions";
import { getWorkflows, type Workflow } from "@/services/db/workflows";
import { getBundledSenders, setSenderRule } from "@/services/db/senderRules";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { useContextMenuStore } from "@/stores/contextMenuStore";
import { useThreadStore, threadAccountId } from "@/stores/threadStore";
import { useAccountStore } from "@/stores/accountStore";
import { getActiveLabel } from "@/router/navigate";
import { useComposerStore } from "@/stores/composerStore";
import { useLabelStore } from "@/stores/labelStore";
import { archiveThread, trashThread, permanentDeleteThread, markThreadRead, starThread, spamThread, addThreadLabel, removeThreadLabel } from "@/services/emailActions";
import { deleteThread as deleteThreadFromDb, pinThread as pinThreadDb, unpinThread as unpinThreadDb, muteThread as muteThreadDb, unmuteThread as unmuteThreadDb } from "@/services/db/threads";
import { deleteDraftsForThread } from "@/services/gmail/draftDeletion";
import { getGmailClient } from "@/services/gmail/tokenManager";
import { getMessagesForThread } from "@/services/db/messages";
import { snoozeThread } from "@/services/snooze/snoozeManager";
import { getEnabledQuickStepsForAccount, type DbQuickStep } from "@/services/db/quickSteps";
import { executeQuickStep } from "@/services/quickSteps/executor";
import type { QuickStep, QuickStepAction } from "@/services/quickSteps/types";
import { SnoozeDialog } from "../email/SnoozeDialog";
import {
  Reply,
  ReplyAll,
  Forward,
  Archive,
  Trash2,
  Mail,
  MailOpen,
  Star,
  Clock,
  Pin,
  Ban,
  Tag,
  FolderInput,
  ExternalLink,
  Pencil,
  Copy,
  Layers,
  VolumeX,
  Zap,
  Code,
  RefreshCw,
  UserSearch,
} from "lucide-react";
import { openSenderMail } from "@/services/senderMail";
import { triggerSync } from "@/services/gmail/syncManager";
import { useUIStore } from "@/stores/uiStore";
import { setThreadCategory, ALL_CATEGORIES } from "@/services/db/threadCategories";
import { useShortcutLabel } from "@/hooks/useShortcutLabel";

function buildQuote(msg: { from_name: string | null; from_address: string | null; date: string | number; body_html: string | null; body_text: string | null }): string {
  const date = new Date(msg.date).toLocaleString();
  const from = msg.from_name
    ? `${msg.from_name} &lt;${msg.from_address}&gt;`
    : (msg.from_address ?? "Unknown");
  return `<br><br><div style="border-left:2px solid #ccc;padding-left:12px;margin-left:0;color:#666">On ${date}, ${from} wrote:<br>${msg.body_html ?? msg.body_text ?? ""}</div>`;
}

function buildForwardQuote(msg: { from_name: string | null; from_address: string | null; date: string | number; subject: string | null; to_addresses: string | null; body_html: string | null; body_text: string | null }): string {
  const date = new Date(msg.date).toLocaleString();
  return `<br><br>---------- Forwarded message ---------<br>From: ${msg.from_name ?? ""} &lt;${msg.from_address ?? ""}&gt;<br>Date: ${date}<br>Subject: ${msg.subject ?? ""}<br>To: ${msg.to_addresses ?? ""}<br><br>${msg.body_html ?? msg.body_text ?? ""}`;
}

export function ContextMenuPortal() {
  const menuType = useContextMenuStore((s) => s.menuType);
  const position = useContextMenuStore((s) => s.position);
  const data = useContextMenuStore((s) => s.data);
  const closeMenu = useContextMenuStore((s) => s.closeMenu);
  const [snoozeTarget, setSnoozeTarget] = useState<{ threadIds: string[]; accountId: string } | null>(null);

  if (!menuType) {
    if (snoozeTarget) {
      return (
        <SnoozeDialog
          onSnooze={async (until) => {
            for (const id of snoozeTarget.threadIds) {
              await snoozeThread(snoozeTarget.accountId, id, until);
              useThreadStore.getState().removeThread(id);
            }
            setSnoozeTarget(null);
          }}
          onClose={() => setSnoozeTarget(null)}
        />
      );
    }
    return null;
  }

  return (
    <>
      {menuType === "sidebarLabel" && (
        <SidebarLabelMenu position={position} data={data} onClose={closeMenu} />
      )}
      {menuType === "sidebarNav" && (
        <SidebarNavMenu position={position} data={data} onClose={closeMenu} />
      )}
      {menuType === "thread" && (
        <ThreadMenu
          position={position}
          data={data}
          onClose={closeMenu}
          onSnooze={setSnoozeTarget}
        />
      )}
      {menuType === "message" && (
        <MessageMenu position={position} data={data} onClose={closeMenu} />
      )}
      {snoozeTarget && (
        <SnoozeDialog
          onSnooze={async (until) => {
            for (const id of snoozeTarget.threadIds) {
              await snoozeThread(snoozeTarget.accountId, id, until);
              useThreadStore.getState().removeThread(id);
            }
            setSnoozeTarget(null);
          }}
          onClose={() => setSnoozeTarget(null)}
        />
      )}
    </>
  );
}

function SidebarLabelMenu({
  position,
  data,
  onClose,
}: {
  position: { x: number; y: number };
  data: Record<string, unknown>;
  onClose: () => void;
}) {
  const onEdit = data["onEdit"] as (() => void) | undefined;
  const onDelete = data["onDelete"] as (() => void) | undefined;
  const activeAccountId = useAccountStore((s) => s.activeAccountId);

  const handleSync = () => {
    if (!activeAccountId) return;
    const labelId = data["labelId"] as string | undefined;
    useUIStore.getState().setSyncingFolder(labelId ?? "label");
    triggerSync([activeAccountId]);
  };

  const items: ContextMenuItem[] = [
    {
      id: "sync-folder",
      label: "Sync this folder",
      icon: RefreshCw,
      action: handleSync,
    },
    { id: "sep-sync", label: "", separator: true },
    {
      id: "edit-label",
      label: "Edit label",
      icon: Pencil,
      action: () => onEdit?.(),
    },
    {
      id: "delete-label",
      label: "Delete label",
      icon: Trash2,
      danger: true,
      action: () => onDelete?.(),
    },
  ];

  return <ContextMenu items={items} position={position} onClose={onClose} />;
}

function SidebarNavMenu({
  position,
  data,
  onClose,
}: {
  position: { x: number; y: number };
  data: Record<string, unknown>;
  onClose: () => void;
}) {
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const navId = data["navId"] as string;

  const handleSync = () => {
    if (!activeAccountId) return;
    useUIStore.getState().setSyncingFolder(navId);
    triggerSync([activeAccountId]);
  };

  const items: ContextMenuItem[] = [
    {
      id: "sync-folder",
      label: "Sync this folder",
      icon: RefreshCw,
      action: handleSync,
    },
  ];

  return <ContextMenu items={items} position={position} onClose={onClose} />;
}

function ThreadMenu({
  position,
  data,
  onClose,
  onSnooze,
}: {
  position: { x: number; y: number };
  data: Record<string, unknown>;
  onClose: () => void;
  onSnooze: (target: { threadIds: string[]; accountId: string }) => void;
}) {
  const threadId = data["threadId"] as string;
  const threads = useThreadStore((s) => s.threads);
  const selectedThreadIds = useThreadStore((s) => s.selectedThreadIds);
  const activeAccountId = useAccountStore((s) => s.activeAccountId);
  const activeLabel = getActiveLabel();
  const labels = useLabelStore((s) => s.labels);
  const openComposer = useComposerStore((s) => s.openComposer);
  const shortcutLabel = useShortcutLabel();
  const [quickSteps, setQuickSteps] = useState<DbQuickStep[]>([]);

  useEffect(() => {
    if (!activeAccountId) return;
    getEnabledQuickStepsForAccount(activeAccountId).then(setQuickSteps).catch(() => {
      // quick_steps table may not exist yet before migration
    });
  }, [activeAccountId]);

  // Determine target threads: if right-clicked thread is in multi-select, use all selected; otherwise just this one
  const isInMultiSelect = selectedThreadIds.has(threadId);
  const targetIds = isInMultiSelect && selectedThreadIds.size > 1
    ? [...selectedThreadIds]
    : [threadId];
  const isMulti = targetIds.length > 1;

  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [bundledSenders, setBundledSenders] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    getWorkflows().then(setWorkflows).catch(() => {});
    getBundledSenders().then(setBundledSenders).catch(() => {});
  }, []);

  const thread = threads.find((t) => t.id === threadId);
  if (!thread || !activeAccountId) {
    return <ContextMenu items={[]} position={position} onClose={onClose} />;
  }

  const targetIdSet = new Set(targetIds);
  const targetThreads = threads.filter((t) => targetIdSet.has(t.id));

  const isTrashView = activeLabel === "trash";
  const isDraftsView = activeLabel === "drafts";
  const isSpamView = activeLabel === "spam";

  // For single thread: show current state. For multi: be generic
  const isRead = isMulti ? true : thread.isRead;
  const isStarred = isMulti ? false : thread.isStarred;
  const isPinned = isMulti ? false : thread.isPinned;
  const isMuted = isMulti ? false : thread.isMuted;

  const handleReply = async () => {
    const messages = await getMessagesForThread(activeAccountId, thread.id);
    const lastMessage = messages[messages.length - 1];
    if (!lastMessage) return;
    const replyTo = lastMessage.reply_to ?? lastMessage.from_address;
    openComposer({
      mode: "reply",
      to: replyTo ? [replyTo] : [],
      subject: `Re: ${lastMessage.subject ?? ""}`,
      bodyHtml: buildQuote(lastMessage),
      threadId: lastMessage.thread_id,
      inReplyToMessageId: lastMessage.id,
    });
  };

  const handleReplyAll = async () => {
    const messages = await getMessagesForThread(activeAccountId, thread.id);
    const lastMessage = messages[messages.length - 1];
    if (!lastMessage) return;
    const replyTo = lastMessage.reply_to ?? lastMessage.from_address;
    const allRecipients = new Set<string>();
    if (replyTo) allRecipients.add(replyTo);
    if (lastMessage.to_addresses) {
      lastMessage.to_addresses.split(",").forEach((a) => allRecipients.add(a.trim()));
    }
    const ccList: string[] = [];
    if (lastMessage.cc_addresses) {
      lastMessage.cc_addresses.split(",").forEach((a) => ccList.push(a.trim()));
    }
    openComposer({
      mode: "replyAll",
      to: Array.from(allRecipients),
      cc: ccList,
      subject: `Re: ${lastMessage.subject ?? ""}`,
      bodyHtml: buildQuote(lastMessage),
      threadId: lastMessage.thread_id,
      inReplyToMessageId: lastMessage.id,
    });
  };

  const handleForward = async () => {
    const messages = await getMessagesForThread(activeAccountId, thread.id);
    const lastMessage = messages[messages.length - 1];
    if (!lastMessage) return;
    openComposer({
      mode: "forward",
      to: [],
      subject: `Fwd: ${lastMessage.subject ?? ""}`,
      bodyHtml: buildForwardQuote(lastMessage),
      threadId: lastMessage.thread_id,
      inReplyToMessageId: lastMessage.id,
    });
  };

  const handleArchive = async () => {
    for (const id of targetIds) {
      await archiveThread(threadAccountId(id, activeAccountId), id, []);
    }
  };

  const handleDelete = async () => {
    for (const id of targetIds) {
      if (isTrashView) {
        await permanentDeleteThread(threadAccountId(id, activeAccountId), id, []);
        await deleteThreadFromDb(threadAccountId(id, activeAccountId), id);
      } else if (isDraftsView) {
        useThreadStore.getState().removeThread(id);
        try {
          const client = await getGmailClient(activeAccountId);
          await deleteDraftsForThread(client, activeAccountId, id);
        } catch (err) {
          console.error("Failed to delete drafts:", err);
        }
      } else {
        await trashThread(threadAccountId(id, activeAccountId), id, []);
      }
    }
  };

  const handleToggleRead = async () => {
    for (const id of targetIds) {
      const t = threads.find((th) => th.id === id);
      if (!t) continue;
      await markThreadRead(threadAccountId(id, activeAccountId), id, [], !t.isRead);
    }
  };

  const handleToggleStar = async () => {
    for (const id of targetIds) {
      const t = threads.find((th) => th.id === id);
      if (!t) continue;
      await starThread(threadAccountId(id, activeAccountId), id, [], !t.isStarred);
    }
  };

  const handleTogglePin = async () => {
    for (const id of targetIds) {
      const t = threads.find((th) => th.id === id);
      if (!t) continue;
      const newPinned = !t.isPinned;
      useThreadStore.getState().updateThread(id, { isPinned: newPinned });
      if (newPinned) {
        await pinThreadDb(threadAccountId(id, activeAccountId), id);
      } else {
        await unpinThreadDb(threadAccountId(id, activeAccountId), id);
      }
    }
  };

  const handleSpam = async () => {
    for (const id of targetIds) {
      await spamThread(threadAccountId(id, activeAccountId), id, [], !isSpamView);
    }
  };

  const handleSnooze = () => {
    onSnooze({ threadIds: [...targetIds], accountId: activeAccountId });
  };

  const handleToggleMute = async () => {
    for (const id of targetIds) {
      const t = threads.find((th) => th.id === id);
      if (!t) continue;
      const newMuted = !t.isMuted;
      if (newMuted) {
        await muteThreadDb(threadAccountId(id, activeAccountId), id);
        await archiveThread(threadAccountId(id, activeAccountId), id, []);
      } else {
        await unmuteThreadDb(threadAccountId(id, activeAccountId), id);
        useThreadStore.getState().updateThread(id, { isMuted: false });
      }
    }
  };

  const handlePopOut = async () => {
    try {
      const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
      const windowLabel = `thread-${thread.id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
      const url = `index.html?thread=${encodeURIComponent(thread.id)}&account=${encodeURIComponent(thread.accountId)}`;
      const existing = await WebviewWindow.getByLabel(windowLabel);
      if (existing) {
        await existing.setFocus();
        return;
      }
      const win = new WebviewWindow(windowLabel, {
        url,
        title: thread.subject ?? "Thread",
        width: 800,
        height: 700,
        center: true,
        dragDropEnabled: false,
      });
      win.once("tauri://error", (e) => {
        console.error("Failed to create pop-out window:", e);
      });
    } catch (err) {
      console.error("Failed to open pop-out window:", err);
    }
  };

  const handleToggleLabel = async (labelId: string) => {
    for (const id of targetIds) {
      const t = useThreadStore.getState().threads.find((th) => th.id === id);
      if (!t) continue;
      const hasLabel = t.labelIds.includes(labelId);
      if (hasLabel) {
        await removeThreadLabel(threadAccountId(id, activeAccountId), id, labelId);
        useThreadStore.getState().updateThread(id, {
          labelIds: t.labelIds.filter((l) => l !== labelId),
        });
      } else {
        await addThreadLabel(threadAccountId(id, activeAccountId), id, labelId);
        useThreadStore.getState().updateThread(id, {
          labelIds: [...t.labelIds, labelId],
        });
      }
    }
  };

  // Build label submenu items
  const labelItems: ContextMenuItem[] = labels.map((label) => {
    // For single thread, show checkmark if label is applied
    const isApplied = !isMulti && thread.labelIds.includes(label.id);
    return {
      id: `label-${label.id}`,
      label: label.name,
      checked: isApplied,
      action: () => handleToggleLabel(label.id),
    };
  });

  const items: ContextMenuItem[] = [
    {
      id: "reply",
      label: "Reply",
      icon: Reply,
      shortcut: shortcutLabel("action.reply"),
      disabled: isMulti,
      action: handleReply,
    },
    {
      id: "reply-all",
      label: "Reply All",
      icon: ReplyAll,
      shortcut: shortcutLabel("action.replyAll"),
      disabled: isMulti,
      action: handleReplyAll,
    },
    {
      id: "forward",
      label: "Forward",
      icon: Forward,
      shortcut: shortcutLabel("action.forward"),
      disabled: isMulti,
      action: handleForward,
    },
    { id: "sep-1", label: "", separator: true },
    {
      id: "archive",
      label: "Archive",
      icon: Archive,
      shortcut: shortcutLabel("action.archive"),
      action: handleArchive,
    },
    {
      id: "delete",
      label: isTrashView ? "Delete Permanently" : "Delete",
      icon: Trash2,
      shortcut: shortcutLabel("action.delete"),
      danger: isTrashView,
      action: handleDelete,
    },
    {
      id: "toggle-read",
      label: isRead ? "Mark as Unread" : "Mark as Read",
      icon: isRead ? Mail : MailOpen,
      action: handleToggleRead,
    },
    {
      id: "toggle-star",
      label: isStarred ? "Unstar" : "Star",
      icon: Star,
      shortcut: shortcutLabel("action.star"),
      action: handleToggleStar,
    },
    { id: "sep-2", label: "", separator: true },
    {
      id: "snooze",
      label: "Snooze...",
      icon: Clock,
      shortcut: "h",
      action: handleSnooze,
    },
    ...(thread.fromAddress
      ? [{
          id: "sender-mail",
          label: "All Mail from Sender",
          icon: UserSearch,
          action: () => openSenderMail(thread.fromAddress!, thread.fromName),
        }]
      : []),
    {
      id: "toggle-pin",
      label: isPinned ? "Unpin" : "Pin",
      icon: Pin,
      shortcut: shortcutLabel("action.pin"),
      action: handleTogglePin,
    },
    {
      id: "toggle-mute",
      label: isMuted ? "Unmute" : "Mute",
      icon: VolumeX,
      shortcut: shortcutLabel("action.mute"),
      action: handleToggleMute,
    },
    {
      id: "spam",
      label: isSpamView ? "Not Spam" : "Report Spam",
      icon: Ban,
      shortcut: shortcutLabel("action.spam"),
      action: handleSpam,
    },
    { id: "sep-3", label: "", separator: true },
    ...(labelItems.length > 0
      ? [{
          id: "apply-label",
          label: "Apply Label",
          icon: Tag,
          children: labelItems,
        }]
      : []),
    {
      id: "move-to-folder",
      label: "Move to Folder",
      icon: FolderInput,
      shortcut: shortcutLabel("action.moveToFolder"),
      action: () => {
        window.dispatchEvent(new CustomEvent("velo-move-to-folder", { detail: { threadIds: [...targetIds] } }));
      },
    },
    {
      id: "move-to-category",
      label: "Move to Category",
      icon: Layers,
      children: ALL_CATEGORIES.map((cat) => ({
        id: `cat-${cat}`,
        label: cat,
        action: async () => {
          for (const id of targetIds) {
            await setThreadCategory(threadAccountId(id, activeAccountId), id, cat, true);
          }
          window.dispatchEvent(new Event("velo-sync-done"));
        },
      })),
    },
    ...(quickSteps.length > 0
      ? [
          { id: "sep-4", label: "", separator: true },
          {
            id: "quick-steps",
            label: "Quick Steps",
            icon: Zap,
            children: quickSteps.map((qs) => {
              let parsedActions: QuickStepAction[] = [];
              try {
                parsedActions = JSON.parse(qs.actions_json) as QuickStepAction[];
              } catch { /* ignore */ }
              return {
                id: `qs-${qs.id}`,
                label: qs.name,
                action: async () => {
                  const step: QuickStep = {
                    id: qs.id,
                    accountId: qs.account_id,
                    name: qs.name,
                    description: qs.description,
                    shortcut: qs.shortcut,
                    actions: parsedActions,
                    icon: qs.icon,
                    isEnabled: qs.is_enabled === 1,
                    continueOnError: qs.continue_on_error === 1,
                    sortOrder: qs.sort_order,
                    createdAt: qs.created_at,
                  };
                  await executeQuickStep(step, [...targetIds], activeAccountId);
                },
              };
            }),
          } as ContextMenuItem,
        ]
      : []),
    { id: "sep-hey", label: "", separator: true },
    {
      id: "reply-later",
      label: !isMulti && thread.pile === "reply_later" ? "Remove from Reply Later" : "Reply Later",
      icon: CornerUpLeft,
      action: () => {
        const off = !isMulti && thread.pile === "reply_later";
        for (const t of targetThreads) void setPile(t, off ? null : "reply_later");
      },
    },
    {
      id: "set-aside",
      label: !isMulti && thread.pile === "set_aside" ? "Remove from Set Aside" : "Set Aside",
      icon: SquareStack,
      action: () => {
        const off = !isMulti && thread.pile === "set_aside";
        for (const t of targetThreads) void setPile(t, off ? null : "set_aside");
      },
    },
    {
      id: "rename",
      label: "Rename Subject...",
      icon: PencilLine,
      disabled: isMulti,
      action: () =>
        promptText({
          title: "Rename subject",
          label: "Shown only to you. Leave empty to restore the original.",
          defaultValue: thread.subjectOverride ?? thread.subject ?? "",
          allowEmpty: true,
          onSubmit: (value) => void renameThread(thread, value),
        }),
    },
    {
      id: "sticky",
      label: thread.stickyNote ? "Edit Sticky Note..." : "Add Sticky Note...",
      icon: StickyNote,
      disabled: isMulti,
      action: () =>
        promptText({
          title: "Sticky note",
          label: "Shown on this conversation's row. Leave empty to remove.",
          defaultValue: thread.stickyNote ?? "",
          allowEmpty: true,
          onSubmit: (value) => void setStickyNote(thread, value),
        }),
    },
    {
      id: "notify",
      label: "Notify Me of Replies",
      icon: BellPlus,
      checked: !isMulti && !!thread.notify,
      disabled: isMulti,
      action: () => void setThreadNotify(thread, !thread.notify),
    },
    ...(isMulti
      ? [{
          id: "merge",
          label: `Merge ${targetThreads.length} Conversations into This One`,
          icon: GitMerge,
          action: () => void mergeThreads(thread, targetThreads),
        }]
      : thread.mergedCount
        ? [{
            id: "unmerge",
            label: `Unmerge ${thread.mergedCount} Conversation${thread.mergedCount === 1 ? "" : "s"}`,
            icon: Split,
            action: () => void unmergeThread(thread),
          }]
        : []),
    ...(thread.fromAddress
      ? [{
          id: "bundle-sender",
          label: bundledSenders.has(thread.fromAddress.toLowerCase()) ? "Stop Bundling This Sender" : "Bundle This Sender",
          icon: Group,
          disabled: isMulti,
          action: async () => {
            const email = thread.fromAddress!.toLowerCase();
            await setSenderRule(email, { bundle: bundledSenders.has(email) ? 0 : 1 });
            window.dispatchEvent(new Event(EXTRAS_CHANGED));
          },
        }]
      : []),
    ...(workflows.length > 0
      ? [{
          id: "workflow",
          label: "Move to Workflow Stage",
          icon: Kanban,
          children: [
            ...workflows.flatMap((w) =>
              w.stages.map((st) => ({
                id: `stage-${st.id}`,
                label: workflows.length > 1 ? `${w.name}: ${st.name}` : st.name,
                checked: !isMulti && thread.stageId === st.id,
                action: () => {
                  for (const t of targetThreads) void setStage(t, st.id);
                },
              })),
            ),
            {
              id: "stage-none",
              label: "Remove from workflow",
              action: () => {
                for (const t of targetThreads) void setStage(t, null);
              },
            },
          ],
        }]
      : []),
    {
      id: "pop-out",
      label: "Open in New Window",
      icon: ExternalLink,
      disabled: isMulti,
      action: handlePopOut,
    },
  ];

  return <ContextMenu items={items} position={position} onClose={onClose} />;
}

function MessageMenu({
  position,
  data,
  onClose,
}: {
  position: { x: number; y: number };
  data: Record<string, unknown>;
  onClose: () => void;
}) {
  const openComposer = useComposerStore((s) => s.openComposer);
  const shortcutLabel = useShortcutLabel();

  const messageId = data["messageId"] as string;
  const threadId = data["threadId"] as string;
  const accountId = data["accountId"] as string | null;
  const fromAddress = data["fromAddress"] as string | null;
  const fromName = data["fromName"] as string | null;
  const replyTo = data["replyTo"] as string | null;
  const toAddresses = data["toAddresses"] as string | null;
  const ccAddresses = data["ccAddresses"] as string | null;
  const subject = data["subject"] as string | null;
  const date = data["date"] as string | number;
  const bodyHtml = data["bodyHtml"] as string | null;
  const bodyText = data["bodyText"] as string | null;

  const msg = { from_name: fromName, from_address: fromAddress, date, body_html: bodyHtml, body_text: bodyText, subject, to_addresses: toAddresses };

  const handleReply = () => {
    const replyAddr = replyTo ?? fromAddress;
    openComposer({
      mode: "reply",
      to: replyAddr ? [replyAddr] : [],
      subject: `Re: ${subject ?? ""}`,
      bodyHtml: buildQuote(msg),
      threadId,
      inReplyToMessageId: messageId,
    });
  };

  const handleReplyAll = () => {
    const replyAddr = replyTo ?? fromAddress;
    const allRecipients = new Set<string>();
    if (replyAddr) allRecipients.add(replyAddr);
    if (toAddresses) {
      toAddresses.split(",").forEach((a) => allRecipients.add(a.trim()));
    }
    const ccList: string[] = [];
    if (ccAddresses) {
      ccAddresses.split(",").forEach((a) => ccList.push(a.trim()));
    }
    openComposer({
      mode: "replyAll",
      to: Array.from(allRecipients),
      cc: ccList,
      subject: `Re: ${subject ?? ""}`,
      bodyHtml: buildQuote(msg),
      threadId,
      inReplyToMessageId: messageId,
    });
  };

  const handleForward = () => {
    openComposer({
      mode: "forward",
      to: [],
      subject: `Fwd: ${subject ?? ""}`,
      bodyHtml: buildForwardQuote(msg),
      threadId,
      inReplyToMessageId: messageId,
    });
  };

  const handleCopy = async () => {
    const text = bodyText ?? "";
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback: no-op in non-secure contexts
    }
  };

  const items: ContextMenuItem[] = [
    {
      id: "reply",
      label: "Reply",
      icon: Reply,
      shortcut: shortcutLabel("action.reply"),
      action: handleReply,
    },
    {
      id: "reply-all",
      label: "Reply All",
      icon: ReplyAll,
      shortcut: shortcutLabel("action.replyAll"),
      action: handleReplyAll,
    },
    {
      id: "forward",
      label: "Forward",
      icon: Forward,
      shortcut: shortcutLabel("action.forward"),
      action: handleForward,
    },
    { id: "sep-1", label: "", separator: true },
    {
      id: "copy-text",
      label: "Copy Message Text",
      icon: Copy,
      action: handleCopy,
    },
    ...(accountId
      ? [
          { id: "sep-2", label: "", separator: true },
          {
            id: "view-source",
            label: "View Source",
            icon: Code,
            action: () => {
              window.dispatchEvent(
                new CustomEvent("velo-view-raw-message", {
                  detail: { messageId, accountId },
                }),
              );
            },
          },
        ]
      : []),
  ];

  return <ContextMenu items={items} position={position} onClose={onClose} />;
}
