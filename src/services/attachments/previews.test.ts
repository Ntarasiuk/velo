import { getAttachmentPreviews } from "./previews";

const select = vi.fn();
vi.mock("../db/connection", () => ({ getDb: async () => ({ select }) }));
vi.mock("../email/providerFactory", () => ({ getEmailProvider: vi.fn() }));

const att = (id: string, filename: string, over: Record<string, unknown> = {}) => ({
  id,
  message_id: "m",
  account_id: "a",
  filename,
  mime_type: "image/png",
  size: 300_000,
  gmail_attachment_id: "g",
  local_path: null,
  content_id: null,
  thread_id: "t",
  ...over,
});

describe("getAttachmentPreviews", () => {
  it("keeps photos and files, drops logos and signature art", async () => {
    select.mockResolvedValue([
      att("photo", "IMG_4021.jpg", { mime_type: "image/jpeg" }),
      att("pdf", "logo-guidelines.pdf", { mime_type: "application/pdf" }),
      att("tiny", "pic.png", { size: 9_000 }),
      att("cid", "team.png", { content_id: "abc@x" }),
      att("outlook", "image001.png"),
      att("named", "Company_Logo.png"),
      att("social", "linkedin.png"),
    ]);
    const previews = await getAttachmentPreviews(["t"]);
    expect(previews.get("t")!.items.map((a) => a.id)).toEqual(["photo", "pdf"]);
  });

  it("caps each thread and counts the rest", async () => {
    select.mockResolvedValue(Array.from({ length: 6 }, (_, i) => att(`p${i}`, `photo${i}.jpg`)));
    const entry = (await getAttachmentPreviews(["t"])).get("t")!;
    expect(entry.items).toHaveLength(4);
    expect(entry.more).toBe(2);
  });

  it("does not query for an empty list", async () => {
    select.mockClear();
    expect((await getAttachmentPreviews([])).size).toBe(0);
    expect(select).not.toHaveBeenCalled();
  });
});
