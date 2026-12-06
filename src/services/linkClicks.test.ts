import { describe, it, expect, vi, beforeEach } from "vitest";

const addLinkClick = vi.fn((_click: unknown) => Promise.resolve());
let handler: ((event: { payload: string }) => void) | undefined;

vi.mock("@/services/db/linkClicks", () => ({ addLinkClick: (click: unknown) => addLinkClick(click) }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (_name: string, cb: (event: { payload: string }) => void) => {
    handler = cb;
    return Promise.resolve(() => {});
  },
}));

import { registerMailFrame, startLinkClickRecorder } from "./linkClicks";

function frame(html: string): Document {
  const doc = document.implementation.createHTMLDocument("");
  doc.body.innerHTML = html;
  return doc;
}

describe("link click recorder", () => {
  beforeEach(() => {
    addLinkClick.mockClear();
    startLinkClickRecorder();
  });

  it("attributes an opened URL to the message whose frame holds the link", () => {
    const source = { accountId: "a", threadId: "t", messageId: "m", senderAddress: "shop@example.com" };
    const unregister = registerMailFrame(frame('<a href="https://example.com/deal?x=1">See the deal</a>'), source);
    handler?.({ payload: "https://example.com/deal?x=1" });
    expect(addLinkClick).toHaveBeenCalledWith({ ...source, url: "https://example.com/deal?x=1", linkText: "See the deal" });
    unregister();
  });

  it("ignores URLs that are in no mail frame", () => {
    const unregister = registerMailFrame(frame('<a href="https://example.com/a">a</a>'), {
      accountId: "a", threadId: "t", messageId: "m", senderAddress: null,
    });
    handler?.({ payload: "https://accounts.google.com/o/oauth2/auth" });
    expect(addLinkClick).not.toHaveBeenCalled();
    unregister();
  });
});
