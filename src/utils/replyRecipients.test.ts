import { describe, it, expect } from "vitest";
import { replyRecipients, splitAddresses } from "./replyRecipients";

const ME = new Set(["me@gmail.com", "me@work.com"]);
const msg = (over: Partial<Record<"from_address" | "reply_to" | "to_addresses" | "cc_addresses", string | null>>) => ({
  from_address: "sam@x.com", reply_to: null, to_addresses: null, cc_addresses: null, ...over,
});

describe("replyRecipients", () => {
  it("leaves you out of reply all however your address is written", () => {
    const r = replyRecipients(msg({ to_addresses: "<me@gmail.com>, Ann <ann@x.com>", cc_addresses: '"Me" <ME@work.com>, bob@x.com' }), ME, true);
    expect(r).toEqual({ to: ["sam@x.com", "ann@x.com"], cc: ["bob@x.com"] });
  });

  it("keeps quoted names with commas in one piece", () => {
    expect(splitAddresses('"Doe, Jane" <jane@x.com>, bob@x.com')).toEqual(['"Doe, Jane" <jane@x.com>', "bob@x.com"]);
  });

  it("replies to the reply-to address", () => {
    expect(replyRecipients(msg({ reply_to: "list@x.com" }), ME, false)).toEqual({ to: ["list@x.com"], cc: [] });
  });

  it("replying to your own message goes to the people you sent it to", () => {
    const own = msg({ from_address: "Me <me@gmail.com>", to_addresses: "ann@x.com, bob@x.com", cc_addresses: "cat@x.com" });
    expect(replyRecipients(own, ME, false)).toEqual({ to: ["ann@x.com", "bob@x.com"], cc: [] });
    expect(replyRecipients(own, ME, true)).toEqual({ to: ["ann@x.com", "bob@x.com"], cc: ["cat@x.com"] });
  });

  it("never lists anyone twice", () => {
    expect(replyRecipients(msg({ to_addresses: "SAM@x.com", cc_addresses: "sam@x.com" }), ME, true)).toEqual({ to: ["sam@x.com"], cc: [] });
  });

  it("a note to yourself replies to you rather than to no one", () => {
    const note = msg({ from_address: "me@gmail.com", to_addresses: "me@gmail.com", cc_addresses: null });
    expect(replyRecipients(note, ME, false).to).toEqual(["me@gmail.com"]);
  });
});
