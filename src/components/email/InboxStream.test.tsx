import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { useState } from "react";
import { act, render, screen } from "@testing-library/react";
import { InboxStream } from "./InboxStream";
import type { Thread } from "@/stores/threadStore";

vi.mock("@/services/bulkThreadActions", () => ({ runBulkThreadAction: vi.fn(() => Promise.resolve(0)) }));
vi.mock("./ThreadCard", () => ({
  ThreadCard: ({ thread }: { thread: Thread }) => <div>{thread.subject}</div>,
}));

const NOW = Date.now();

function makeThread(i: number): Thread {
  return {
    id: `t${i}`,
    accountId: "a1",
    subject: `Subject ${i}`,
    snippet: "",
    lastMessageAt: NOW - i * 1000,
    messageCount: 1,
    isRead: true,
    isStarred: false,
    isPinned: false,
    isMuted: false,
    hasAttachments: false,
    labelIds: ["INBOX"],
    fromName: `Sender ${i}`,
    fromAddress: `s${i}@example.com`,
  } as Thread;
}

/** jsdom has no layout: give scroll elements a viewport so the virtualizer renders rows. */
let clientHeight: PropertyDescriptor | undefined;
beforeAll(() => {
  clientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 600 });
});
afterAll(() => {
  if (clientHeight) Object.defineProperty(HTMLElement.prototype, "clientHeight", clientHeight);
});

const threads = Array.from({ length: 3000 }, (_, i) => makeThread(i));

function Harness({ selectedThreadId }: { selectedThreadId: string | null }) {
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);
  return (
    <div ref={setScrollElement} style={{ overflowY: "auto" }}>
      <InboxStream
        scrollElement={scrollElement}
        threads={threads}
        categoryMap={null}
        canSweep
        selectedThreadId={selectedThreadId}
        onThreadClick={vi.fn()}
        onThreadContextMenu={vi.fn()}
        followUpThreadIds={new Set()}
      />
    </div>
  );
}

describe("InboxStream", () => {
  it("mounts only the rows near the viewport", () => {
    const { container } = render(<Harness selectedThreadId={null} />);
    expect(screen.getByText("Subject 0")).toBeInTheDocument();
    expect(screen.queryByText("Subject 2999")).not.toBeInTheDocument();
    expect(container.querySelectorAll("[data-thread-id]").length).toBeLessThan(40);
  });

  it("keeps the selected thread mounted and scrolls it into view", async () => {
    const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
    const { rerender, container } = render(<Harness selectedThreadId={null} />);
    rerender(<Harness selectedThreadId="t2999" />);
    const row = container.querySelector<HTMLElement>('[data-thread-id="t2999"]');
    expect(row).toBeInTheDocument();
    // Placed at its spot in the list, far below the first screen.
    expect(parseFloat(row!.style.top)).toBeGreaterThan(100_000);
    await act(() => new Promise((done) => requestAnimationFrame(() => done(undefined))));
    expect(scrollIntoView).toHaveBeenCalled();
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(row);
    scrollIntoView.mockRestore();
  });
});
