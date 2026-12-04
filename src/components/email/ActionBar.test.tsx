import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { ActionBar } from "./ActionBar";
import type { Thread } from "@/stores/threadStore";
import type { DbMessage } from "@/services/db/messages";

const archiveThread = vi.fn(() => Promise.resolve());

vi.mock("@/services/emailActions", () => ({
  archiveThread: (...args: unknown[]) => archiveThread(...(args as [])),
  trashThread: vi.fn(),
  permanentDeleteThread: vi.fn(),
  markThreadRead: vi.fn(),
  starThread: vi.fn(),
  spamThread: vi.fn(),
}));
vi.mock("@/services/db/threads", () => ({
  deleteThread: vi.fn(),
  pinThread: vi.fn(),
  unpinThread: vi.fn(),
  muteThread: vi.fn(),
  unmuteThread: vi.fn(),
}));
vi.mock("@/services/gmail/draftDeletion", () => ({ deleteDraftsForThread: vi.fn() }));
vi.mock("@/services/snooze/snoozeManager", () => ({ snoozeThread: vi.fn() }));
vi.mock("@/services/gmail/tokenManager", () => ({ getGmailClient: vi.fn() }));
vi.mock("@/services/db/followUpReminders", () => ({
  insertFollowUpReminder: vi.fn(),
  getFollowUpForThread: vi.fn(() => Promise.resolve(null)),
  cancelFollowUpForThread: vi.fn(),
}));
vi.mock("./SnoozeDialog", () => ({ SnoozeDialog: () => null }));
vi.mock("./FollowUpDialog", () => ({ FollowUpDialog: () => null }));
vi.mock("@/hooks/useRouteNavigation", () => ({ useActiveLabel: () => "inbox" }));
vi.mock("@/stores/threadStore", () => ({
  useThreadStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ updateThread: vi.fn(), removeThread: vi.fn() }),
}));
vi.mock("@/stores/accountStore", () => ({
  useAccountStore: (selector: (s: Record<string, unknown>) => unknown) => selector({ activeAccountId: "a1" }),
}));

const thread = {
  id: "t1",
  accountId: "a1",
  subject: "Hi",
  snippet: "",
  lastMessageAt: 0,
  messageCount: 1,
  isRead: true,
  isStarred: false,
  isPinned: false,
  isMuted: false,
  hasAttachments: false,
  labelIds: ["INBOX"],
  fromName: "Alice",
  fromAddress: "alice@example.com",
} as Thread;

const messages = [{ id: "m1", list_unsubscribe: null }] as unknown as DbMessage[];

describe("ActionBar", () => {
  beforeEach(() => vi.clearAllMocks());

  it("is a named toolbar with one tab stop and arrow-key navigation", async () => {
    render(<ActionBar thread={thread} messages={messages} />);
    await act(async () => {});
    const toolbar = screen.getByRole("toolbar", { name: "Thread actions" });
    const reply = screen.getByRole("button", { name: "Reply" });
    const tabStops = toolbar.querySelectorAll('button[tabindex="0"]');
    expect(tabStops).toHaveLength(1);
    act(() => reply.focus());
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Reply All" }));
  });

  it("names buttons with their shortcut hint in the tooltip", () => {
    render(<ActionBar thread={thread} messages={messages} />);
    const archive = screen.getByRole("button", { name: "Archive" });
    const tooltipId = archive.getAttribute("aria-labelledby");
    expect(document.getElementById(tooltipId!)).toHaveTextContent("ArchiveE");
  });

  it("archives on click", async () => {
    render(<ActionBar thread={thread} messages={messages} />);
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    await act(async () => {});
    expect(archiveThread).toHaveBeenCalledWith("a1", "t1", []);
  });

  it("keeps reply buttons focusable but inert for no-reply senders", () => {
    const onReply = vi.fn();
    render(<ActionBar thread={thread} messages={messages} noReply onReply={onReply} />);
    const [reply] = screen.getAllByRole("button", { name: "This sender does not accept replies" });
    expect(reply).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(reply!);
    expect(onReply).not.toHaveBeenCalled();
  });
});
