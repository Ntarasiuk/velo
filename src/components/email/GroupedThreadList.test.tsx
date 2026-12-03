import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { GroupedThreadList } from "./GroupedThreadList";
import type { Thread } from "@/stores/threadStore";

const runBulkThreadAction = vi.fn((..._args: unknown[]) => Promise.resolve(0));

vi.mock("@/services/bulkThreadActions", () => ({
  runBulkThreadAction: (...args: unknown[]) => runBulkThreadAction(...args),
  unsubscribeFromSender: vi.fn(() => Promise.resolve(true)),
}));
vi.mock("@/hooks/useAvatar", () => ({ useAvatar: () => null }));
vi.mock("./ThreadCard", () => ({
  ThreadCard: ({ thread }: { thread: Thread }) => <div>{thread.subject}</div>,
}));

function makeThread(id: string): Thread {
  return {
    id,
    accountId: "a1",
    subject: `Subject ${id}`,
    snippet: "",
    lastMessageAt: Date.now(),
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
}

function renderList() {
  return render(
    <GroupedThreadList
      threads={[makeThread("t1"), makeThread("t2")]}
      groupBy="sender"
      selectedThreadId={null}
      archiveRemoves
      canTrash
      onThreadClick={vi.fn()}
      onThreadContextMenu={vi.fn()}
      followUpThreadIds={new Set()}
    />,
  );
}

describe("GroupedThreadList", () => {
  beforeEach(() => vi.clearAllMocks());

  it("mounts header actions only while the header is hovered", () => {
    renderList();
    const header = screen.getByRole("button", { expanded: false });
    expect(screen.queryByRole("button", { name: "Archive all 2" })).not.toBeInTheDocument();
    fireEvent.mouseEnter(header);
    expect(screen.getByRole("button", { name: "Archive all 2" })).toBeInTheDocument();
    fireEvent.mouseLeave(header);
    expect(screen.queryByRole("button", { name: "Archive all 2" })).not.toBeInTheDocument();
  });

  it("runs an action without toggling the group", async () => {
    renderList();
    const header = screen.getByRole("button", { expanded: false });
    fireEvent.mouseEnter(header);
    fireEvent.click(screen.getByRole("button", { name: "Archive all 2" }));
    await act(async () => {});
    expect(runBulkThreadAction).toHaveBeenCalledWith(expect.any(Array), "archive", true);
    expect(header).toHaveAttribute("aria-expanded", "false");
  });

  it("toggles the group with Enter on the header", () => {
    renderList();
    const header = screen.getByRole("button", { expanded: false });
    act(() => header.focus());
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Subject t1")).toBeInTheDocument();
  });
});
