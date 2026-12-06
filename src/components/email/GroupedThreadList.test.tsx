import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from "vitest";
import { useState } from "react";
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

/** jsdom has no layout: give scroll elements a viewport so the virtualizer renders rows. */
const VIEWPORT = 600;
let clientHeight: PropertyDescriptor | undefined;
beforeAll(() => {
  clientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => VIEWPORT });
});
afterAll(() => {
  if (clientHeight) Object.defineProperty(HTMLElement.prototype, "clientHeight", clientHeight);
});

function Harness({ threads }: { threads: Thread[] }) {
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);
  return (
    <div ref={setScrollElement} style={{ overflowY: "auto" }}>
      <GroupedThreadList
        scrollElement={scrollElement}
        threads={threads}
        groupBy="sender"
        selectedThreadId={null}
        archiveRemoves
        canTrash
        onThreadClick={vi.fn()}
        onThreadContextMenu={vi.fn()}
        followUpThreadIds={new Set()}
      />
    </div>
  );
}

function renderList(threads = [makeThread("t1"), makeThread("t2")]) {
  return render(<Harness threads={threads} />);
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

  it("mounts only the group headers near the viewport", () => {
    const threads = Array.from({ length: 2000 }, (_, i) => ({
      ...makeThread(`t${i}`),
      fromName: `Sender ${i}`,
      fromAddress: `s${i}@example.com`,
    }));
    renderList(threads);
    expect(screen.getByText("2,000 conversations from 2,000 senders")).toBeInTheDocument();
    const headers = screen.getAllByRole("button", { expanded: false });
    expect(headers.length).toBeGreaterThan(5);
    expect(headers.length).toBeLessThan(40);
  });

  it("mounts only the open group's threads near the viewport", () => {
    const threads = Array.from({ length: 60 }, (_, i) => makeThread(`t${i}`));
    renderList(threads);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByText("Subject t0")).toBeInTheDocument();
    expect(screen.queryByText("Subject t45")).not.toBeInTheDocument();
  });
});
