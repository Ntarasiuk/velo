import { describe, it, expect } from "vitest";
import { splitQuotedHtml, splitQuotedText } from "./quotedText";

describe("splitQuotedHtml", () => {
  it("drops a Gmail quote and its attribution", () => {
    const html = `<div dir="ltr">Sounds good</div><br><div class="gmail_quote"><div class="gmail_attr">On Thu, Dec 3 Nathan wrote:</div><blockquote>old</blockquote></div>`;
    const r = splitQuotedHtml(html);
    expect(r.hasQuote).toBe(true);
    expect(r.body).toContain("Sounds good");
    expect(r.body).not.toContain("old");
    expect(r.body).not.toContain("wrote:");
  });

  it("drops an Apple Mail cite quote, the attribution line, and what follows", () => {
    const html = `<div>Thanks!</div><div>On Dec 2, Kate wrote:</div><blockquote type="cite">earlier</blockquote><div>trailing</div>`;
    const r = splitQuotedHtml(html);
    expect(r.hasQuote).toBe(true);
    expect(r.body).toBe("<div>Thanks!</div>");
  });

  it("removes siblings after a nested quote at every level", () => {
    const html = `<div><p>Reply</p><div class="gmail_quote">q</div><p>after</p></div><p>outer after</p>`;
    expect(splitQuotedHtml(html).body).toBe("<div><p>Reply</p></div>");
  });

  it("keeps forwarded messages", () => {
    const html = `<div>FYI</div><div class="gmail_quote">---------- Forwarded message ---------<br>body</div>`;
    expect(splitQuotedHtml(html).hasQuote).toBe(false);
  });

  it("keeps a message that is only a quote", () => {
    const html = `<blockquote type="cite">only quote</blockquote>`;
    expect(splitQuotedHtml(html).hasQuote).toBe(false);
  });

  it("leaves mail without quotes alone", () => {
    expect(splitQuotedHtml("<p>hi</p>")).toEqual({ body: "<p>hi</p>", hasQuote: false });
  });
});

describe("splitQuotedText", () => {
  it("cuts at the attribution line", () => {
    const r = splitQuotedText("Great, thanks\n\nOn Mon, Nov 16, 2026 at 1:57 PM Kate <k@x.com> wrote:\n> hi\n> there");
    expect(r).toEqual({ body: "Great, thanks", hasQuote: true });
  });

  it("cuts an attribution wrapped over two lines", () => {
    const r = splitQuotedText("Yes\n\nOn Mon, Nov 16, 2026 at 1:57 PM Kate <k@x.com>\nwrote:\n> hi");
    expect(r).toEqual({ body: "Yes", hasQuote: true });
  });

  it("cuts a trailing run of quoted lines", () => {
    expect(splitQuotedText("ok\n> a\n>\n> b")).toEqual({ body: "ok", hasQuote: true });
  });

  it("keeps interleaved replies", () => {
    const text = "> question?\nanswer\n> another?\nanswer two";
    expect(splitQuotedText(text).hasQuote).toBe(false);
  });
});
