import { useState, useEffect, useRef, useCallback } from "react";
import { useDebouncer } from "@tanstack/react-pacer";
import {
  Mail, Clock, X, Send, Copy, Star, UserPlus, Check, PenLine,
  Paperclip, Building2, ChevronDown, ChevronRight,
} from "lucide-react";
import {
  getContactByEmail, getContactStats, getRecentThreadsWithContact,
  upsertContact, updateContact, updateContactNotes,
  getAttachmentsFromContact, getContactsFromSameDomain, getLatestAuthResult,
  type ContactStats, type DbContact, type ContactAttachment, type SameDomainContact,
} from "@/services/db/contacts";
import { isVipSender, addVipSender, removeVipSender } from "@/services/db/notificationVips";
import { getAvatar } from "@/services/contacts/avatarService";
import { useThreadStore } from "@/stores/threadStore";
import { appendToOpenLists } from "@/services/threads/threadCollections";
import { useComposerStore } from "@/stores/composerStore";
import { getThreadById, getThreadLabelIds } from "@/services/db/threads";
import { navigateToThread } from "@/router/navigate";
import { formatRelativeDate } from "@/utils/date";
import { formatFileSize, getFileIcon } from "@/utils/fileTypeHelpers";
import { AuthBadge } from "./AuthBadge";
import { SenderDelivery } from "@/components/hey/SenderDelivery";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { TextField } from "@/components/ui/TextField";
import { Textarea } from "@/components/ui/Textarea";

interface ContactSidebarProps {
  email: string;
  name: string | null;
  accountId: string;
  onClose: () => void;
}

export function ContactSidebar({ email, name, accountId, onClose }: ContactSidebarProps) {
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [stats, setStats] = useState<ContactStats | null>(null);
  const [recentThreads, setRecentThreads] = useState<{ thread_id: string; subject: string | null; last_message_at: number | null }[]>([]);
  const [contact, setContact] = useState<DbContact | null>(null);
  const [isVip, setIsVip] = useState(false);
  const [notes, setNotes] = useState("");
  const [notesExpanded, setNotesExpanded] = useState(false);
  const [attachments, setAttachments] = useState<ContactAttachment[]>([]);
  const [sameDomainContacts, setSameDomainContacts] = useState<SameDomainContact[]>([]);
  const [authResults, setAuthResults] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState(false);
  const [addedFeedback, setAddedFeedback] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [editNameValue, setEditNameValue] = useState("");

  const loadedRef = useRef<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const addedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleThreadClick = useCallback(async (threadId: string) => {
    const { threads, threadMap, setThreads } = useThreadStore.getState();
    if (threadMap.has(threadId)) {
      navigateToThread(threadId);
      return;
    }
    const dbThread = await getThreadById(accountId, threadId);
    if (!dbThread) return;
    const labelIds = await getThreadLabelIds(accountId, threadId);
    const mapped = {
      id: dbThread.id,
      accountId: dbThread.account_id,
      subject: dbThread.subject,
      snippet: dbThread.snippet,
      lastMessageAt: dbThread.last_message_at ?? 0,
      messageCount: dbThread.message_count,
      isRead: dbThread.is_read === 1,
      isStarred: dbThread.is_starred === 1,
      isPinned: dbThread.is_pinned === 1,
      isMuted: dbThread.is_muted === 1,
      hasAttachments: dbThread.has_attachments === 1,
      labelIds,
      fromName: dbThread.from_name,
      fromAddress: dbThread.from_address,
    };
    // The list owns its rows: the thread joins it there, or the store directly when no list is open.
    if (!appendToOpenLists(mapped)) setThreads([...threads, mapped]);
    navigateToThread(threadId);
  }, [accountId]);

  useEffect(() => {
    if (!email) return;
    loadedRef.current = email;
    let cancelled = false;

    // Load contact + avatar
    getContactByEmail(email).then((c) => {
      if (cancelled) return;
      setContact(c);
      setNotes(c?.notes ?? "");
      if (c?.avatar_url) {
        setAvatarUrl(c.avatar_url);
      } else {
        getAvatar(email).then((url) => {
          if (!cancelled) setAvatarUrl(url);
        });
      }
    });

    // Load stats
    getContactStats(email).then((s) => { if (!cancelled) setStats(s); });

    // Load recent threads
    getRecentThreadsWithContact(email).then((t) => { if (!cancelled) setRecentThreads(t); });

    // Load VIP status
    isVipSender(accountId, email).then((v) => { if (!cancelled) setIsVip(v); });

    // Load attachments from contact
    getAttachmentsFromContact(email).then((a) => { if (!cancelled) setAttachments(a); });

    // Load same-domain contacts
    getContactsFromSameDomain(email).then((c) => { if (!cancelled) setSameDomainContacts(c); });

    // Load auth results
    getLatestAuthResult(email).then((r) => { if (!cancelled) setAuthResults(r); });

    return () => { cancelled = true; };
  }, [email, accountId]);

  // -- Event handlers --

  const handleCompose = useCallback(() => {
    useComposerStore.getState().openComposer({ mode: "new", to: [email] });
  }, [email]);

  const handleCopyEmail = useCallback(() => {
    navigator.clipboard.writeText(email);
    setCopyFeedback(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopyFeedback(false), 1500);
  }, [email]);

  const handleToggleVip = useCallback(async () => {
    if (isVip) {
      await removeVipSender(accountId, email);
      setIsVip(false);
    } else {
      await addVipSender(accountId, email, name ?? undefined);
      setIsVip(true);
    }
  }, [accountId, email, name, isVip]);

  // Save notes 1s after typing stops; a pending save is written on unmount instead of dropped.
  const { maybeExecute: scheduleNotesSave, cancel: cancelNotesSave } = useDebouncer(
    (address: string, value: string) => void updateContactNotes(address, value),
    { wait: 1000, onUnmount: (d) => d.flush() },
  );

  const handleNotesChange = useCallback((value: string) => {
    setNotes(value);
    scheduleNotesSave(email, value);
  }, [email, scheduleNotesSave]);

  const handleNotesBlur = useCallback(() => {
    cancelNotesSave();
    updateContactNotes(email, notes);
  }, [email, notes, cancelNotesSave]);

  const handleAddContact = useCallback(async () => {
    await upsertContact(email, name);
    const c = await getContactByEmail(email);
    setContact(c);
    setAddedFeedback(true);
    if (addedTimerRef.current) clearTimeout(addedTimerRef.current);
    addedTimerRef.current = setTimeout(() => setAddedFeedback(false), 1500);
  }, [email, name]);

  const handleStartEditName = useCallback(() => {
    setEditNameValue(contact?.display_name ?? name ?? "");
    setEditingName(true);
  }, [contact, name]);

  const handleSaveEditName = useCallback(async () => {
    if (!contact) return;
    const trimmed = editNameValue.trim();
    await updateContact(contact.id, trimmed || null);
    setContact({ ...contact, display_name: trimmed || null });
    setEditingName(false);
  }, [contact, editNameValue]);

  // Cleanup all timers on unmount
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (addedTimerRef.current) clearTimeout(addedTimerRef.current);
    };
  }, []);

  const displayName = contact?.display_name ?? name ?? email.split("@")[0];
  const initial = (displayName?.[0] ?? "?").toUpperCase();
  const domain = email.includes("@") ? email.split("@")[1] : null;

  return (
    <div className="w-72 h-full border-l border-border-secondary bg-bg-primary overflow-y-auto shrink-0">
      <div className="px-4 pt-3 pb-6">
        {/* Close button */}
        <div className="flex justify-end -mr-1">
          <IconButton label="Close contact sidebar" icon={<X className="size-4" />} onClick={onClose} />
        </div>

        {/* Avatar */}
        <div className="flex flex-col items-center text-center mb-4 -mt-2">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={displayName}
              className="w-16 h-16 rounded-full mb-3 object-cover"
            />
          ) : (
            <div className="w-16 h-16 rounded-full bg-bg-tertiary text-text-secondary flex items-center justify-center text-[24px] font-medium mb-3">
              {initial}
            </div>
          )}

          {/* Name + Auth Badge */}
          {editingName ? (
            <div className="flex items-center gap-1 mb-0.5">
              <TextField
                aria-label="Contact name"
                value={editNameValue}
                onChange={(e) => setEditNameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSaveEditName();
                  if (e.key === "Escape") setEditingName(false);
                }}
                autoFocus
                className="w-36"
                inputClassName="h-6! px-1.5! py-0.5! text-center bg-bg-primary!"
              />
              <IconButton
                label="Save name"
                size="xs"
                icon={<Check />}
                onClick={handleSaveEditName}
                className="text-success! hover:text-success/80!"
              />
            </div>
          ) : (
            <div className="flex items-center gap-1 text-[15px] font-semibold tracking-[-0.01em] text-text-primary">
              <span>{displayName}</span>
              <AuthBadge authResults={authResults} />
            </div>
          )}

          <div className="text-[12px] text-text-secondary mt-0.5 max-w-full truncate">
            {email}
          </div>
        </div>

        {/* Quick Actions Row */}
        <div className="flex items-center justify-center gap-2 mb-5">
          <IconButton
            label="Send email"
            variant="secondary"
            size="md"
            icon={<Send className="size-4" />}
            onClick={handleCompose}
            className="rounded-full! bg-bg-tertiary! hover:bg-bg-hover!"
          />
          <IconButton
            label={copyFeedback ? "Copied!" : "Copy email"}
            variant="secondary"
            size="md"
            icon={copyFeedback ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
            onClick={handleCopyEmail}
            className="rounded-full! bg-bg-tertiary! hover:bg-bg-hover!"
          />
          <IconButton
            label={isVip ? "Remove VIP" : "Mark as VIP"}
            variant="secondary"
            size="md"
            icon={<Star className="size-4" fill={isVip ? "currentColor" : "none"} />}
            onClick={handleToggleVip}
            className={`rounded-full! bg-bg-tertiary! hover:bg-bg-hover! ${isVip ? "text-warning!" : ""}`}
          />
        </div>

        <SenderDelivery email={email} />

        {/* Add / Edit Contact */}
        {!contact ? (
          <Button
            onClick={handleAddContact}
            className="w-full mb-5 text-accent! bg-bg-tertiary! hover:bg-bg-hover!"
          >
            {addedFeedback ? (
              <>
                <Check className="size-3 text-success" />
                <span className="text-success">Added!</span>
              </>
            ) : (
              <>
                <UserPlus className="size-3" />
                <span>Add to Contacts</span>
              </>
            )}
          </Button>
        ) : !editingName ? (
          <Button
            variant="ghost"
            size="xs"
            icon={<PenLine className="size-[11px]" />}
            onClick={handleStartEditName}
            className="w-full mb-5 font-normal! hover:bg-transparent! hover:text-text-secondary!"
          >
            Edit name
          </Button>
        ) : null}

        {/* Stats */}
        {stats && (
          <dl className="mb-5 divide-y divide-border-secondary border-y border-border-secondary text-[12px]">
            <div className="flex items-baseline justify-between gap-3 px-2 py-1.5">
              <dt className="flex items-center gap-1.5 text-text-tertiary"><Mail size={12} className="shrink-0" />Emails</dt>
              <dd className="text-text-primary tabular-nums">{stats.emailCount}</dd>
            </div>
            {stats.firstEmail && (
              <div className="flex items-baseline justify-between gap-3 px-2 py-1.5">
                <dt className="flex items-center gap-1.5 text-text-tertiary"><Clock size={12} className="shrink-0" />First email</dt>
                <dd className="text-text-primary tabular-nums">{formatRelativeDate(stats.firstEmail)}</dd>
              </div>
            )}
            {stats.lastEmail && (
              <div className="flex items-baseline justify-between gap-3 px-2 py-1.5">
                <dt className="flex items-center gap-1.5 text-text-tertiary"><Clock size={12} className="shrink-0" />Last email</dt>
                <dd className="text-text-primary tabular-nums">{formatRelativeDate(stats.lastEmail)}</dd>
              </div>
            )}
          </dl>
        )}

        {/* Contact Notes */}
        {contact && (
          <Collapsible open={notesExpanded} onOpenChange={setNotesExpanded} className="mb-5">
            <CollapsibleTrigger className="min-h-0 gap-1 px-2 text-[11px] font-semibold text-text-tertiary mb-1.5 hover:text-text-secondary transition-colors">
              {notesExpanded ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
              Notes
            </CollapsibleTrigger>
            <CollapsiblePanel>
              <Textarea
                aria-label="Contact notes"
                value={notes}
                onChange={(e) => handleNotesChange(e.target.value)}
                onBlur={handleNotesBlur}
                placeholder="Add a note..."
                rows={3}
                textareaClassName="min-h-0! px-2! py-1.5! text-[12px]! bg-bg-tertiary! border-0! text-text-primary!"
              />
            </CollapsiblePanel>
          </Collapsible>
        )}

        {/* Shared Files */}
        {attachments.length > 0 && (
          <div className="mb-5">
            <h4 className="flex items-center gap-1 text-[11px] font-semibold text-text-tertiary mb-1.5 px-2">
              <Paperclip size={11} />
              Shared Files
            </h4>
            <div className="space-y-1">
              {attachments.map((att, i) => (
                <div
                  key={`${att.filename}-${att.date}-${i}`}
                  className="flex items-center gap-2 px-2 py-1.5 text-[12px] rounded-md hover:bg-bg-hover transition-colors"
                >
                  <span className="shrink-0">{getFileIcon(att.mime_type)}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-text-secondary truncate">{att.filename}</div>
                    <div className="text-text-tertiary text-[11px]">
                      {att.size != null && formatFileSize(att.size)}
                      {att.size != null && " \u00B7 "}
                      {formatRelativeDate(att.date)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Same-Domain Contacts */}
        {sameDomainContacts.length > 0 && domain && (
          <div className="mb-5">
            <h4 className="flex items-center gap-1 text-[11px] font-semibold text-text-tertiary mb-1.5 px-2">
              <Building2 size={11} />
              Others at @{domain}
            </h4>
            <div className="space-y-1">
              {sameDomainContacts.map((c) => (
                <div
                  key={c.email}
                  className="flex items-center gap-2 px-2 py-1.5 text-[12px] rounded-md hover:bg-bg-hover transition-colors"
                >
                  {c.avatar_url ? (
                    <img src={c.avatar_url} alt="" className="w-5 h-5 rounded-full shrink-0" />
                  ) : (
                    <div className="w-5 h-5 rounded-full bg-bg-tertiary text-text-secondary flex items-center justify-center text-[9px] font-semibold shrink-0">
                      {(c.display_name?.[0] ?? c.email[0] ?? "?").toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-text-secondary truncate">
                      {c.display_name ?? c.email.split("@")[0]}
                    </div>
                    <div className="text-text-tertiary text-[11px] truncate">{c.email}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Recent threads */}
        {recentThreads.length > 0 && (
          <div>
            <h4 className="text-[11px] font-semibold text-text-tertiary mb-1.5 px-2">
              Recent Conversations
            </h4>
            <div className="space-y-1">
              {recentThreads.map((thread) => (
                <button
                  key={thread.thread_id}
                  onClick={() => handleThreadClick(thread.thread_id)}
                  className="w-full text-left px-2 py-1.5 text-[12px] rounded-md hover:bg-bg-hover transition-colors group"
                >
                  <div className="text-text-secondary group-hover:text-text-primary truncate">
                    {thread.subject ?? "(No subject)"}
                  </div>
                  {thread.last_message_at && (
                    <div className="text-text-tertiary text-[11px] mt-0.5">
                      {formatRelativeDate(thread.last_message_at)}
                    </div>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
