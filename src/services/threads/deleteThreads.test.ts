import { describe, it, expect, vi, beforeEach } from "vitest";

const trashThread = vi.fn(async () => ({ success: true }));
const permanentDeleteThread = vi.fn(async () => ({ success: true }));
const deleteThreadFromDb = vi.fn(async () => {});
const ask = vi.fn(async () => true);
const select = vi.fn();

vi.mock("@/services/emailActions", () => ({
  trashThread: (...a: unknown[]) => trashThread(...(a as [])),
  permanentDeleteThread: (...a: unknown[]) => permanentDeleteThread(...(a as [])),
}));
vi.mock("@/services/db/threads", () => ({ deleteThread: (...a: unknown[]) => deleteThreadFromDb(...(a as [])) }));
vi.mock("@/services/db/connection", () => ({ getDb: async () => ({ select }) }));
vi.mock("@/services/gmail/draftDeletion", () => ({ deleteDraftsForThread: vi.fn() }));
vi.mock("@/services/gmail/tokenManager", () => ({ getGmailClient: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: (...a: unknown[]) => ask(...(a as [])) }));

import { deleteThreads } from "./deleteThreads";

describe("deleteThreads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // t-trash is in Trash; t-inbox is not.
    select.mockImplementation(async (_sql: string, params: string[]) => (params[1] === "t-trash" ? [{ n: 1 }] : []));
  });

  it("trashes mail that isn't in Trash, even from the Trash view (search results)", async () => {
    await deleteThreads([{ id: "t-inbox", accountId: "a" }], "trash");
    expect(trashThread).toHaveBeenCalledWith("a", "t-inbox", []);
    expect(permanentDeleteThread).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks before deleting trashed mail forever", async () => {
    ask.mockResolvedValueOnce(false);
    await deleteThreads([{ id: "t-trash", accountId: "a" }], "trash");
    expect(ask).toHaveBeenCalledOnce();
    expect(permanentDeleteThread).not.toHaveBeenCalled();

    await deleteThreads([{ id: "t-trash", accountId: "a" }], "trash");
    expect(permanentDeleteThread).toHaveBeenCalledWith("a", "t-trash", []);
    expect(deleteThreadFromDb).toHaveBeenCalledWith("a", "t-trash");
  });
});
