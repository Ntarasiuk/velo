import { decodeEntities, normalizeEmail } from "./emailUtils";

describe("normalizeEmail", () => {
  it("lowercases an email address", () => {
    expect(normalizeEmail("User@Example.COM")).toBe("user@example.com");
  });

  it("trims whitespace", () => {
    expect(normalizeEmail("  user@example.com  ")).toBe("user@example.com");
  });

  it("handles both trim and lowercase", () => {
    expect(normalizeEmail("  User@Example.COM  ")).toBe("user@example.com");
  });

  it("returns empty string for empty input", () => {
    expect(normalizeEmail("")).toBe("");
  });

  it("handles already normalized email", () => {
    expect(normalizeEmail("user@example.com")).toBe("user@example.com");
  });

  it("handles mixed-case local and domain parts", () => {
    expect(normalizeEmail("John.Doe@Gmail.Com")).toBe("john.doe@gmail.com");
  });
});

describe("decodeEntities", () => {
  it("decodes numeric and named entities, leaves the rest", () => {
    expect(decodeEntities("Men&#39;s &amp; &#x2014; &lt;b&gt; &foo; &#0;")).toBe("Men's & — <b> &foo; &#0;");
    expect(decodeEntities(null)).toBeNull();
  });
});
