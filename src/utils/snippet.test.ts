import { describe, it, expect } from "vitest";
import { cleanSnippet } from "./snippet";

describe("cleanSnippet", () => {
  it("drops preheader padding and collapses the gaps it leaves", () => {
    expect(cleanSnippet("Updates to our policy ͏ ͏ ‌ ͏ ⠀⠀ ​​")).toBe("Updates to our policy");
    expect(cleanSnippet("a  b\n c")).toBe("a b c");
  });
});
