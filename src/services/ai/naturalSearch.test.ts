import { looksLikeNaturalLanguage, toSearchQuery } from "./naturalSearch";

const complete = vi.fn();
vi.mock("./providerManager", () => ({ getActiveProvider: async () => ({ complete }) }));

describe("looksLikeNaturalLanguage", () => {
  it("is true for a sentence and false for keywords or operator queries", () => {
    expect(looksLikeNaturalLanguage("invoices from stripe last month")).toBe(true);
    expect(looksLikeNaturalLanguage("stripe invoice")).toBe(false);
    expect(looksLikeNaturalLanguage("from:stripe invoice after:2026/11/01")).toBe(false);
  });
});

describe("toSearchQuery", () => {
  it("gives the model today's date and returns its query", async () => {
    complete.mockResolvedValue("from:stripe invoice after:2026/11/01 before:2026/12/01");
    const query = await toSearchQuery("invoices from stripe last month", new Date(2026, 11, 3));
    expect(query).toBe("from:stripe invoice after:2026/11/01 before:2026/12/01");
    expect(complete.mock.calls[0]![0].userContent).toContain("Thursday 2026/12/03");
  });

  it("strips code fences, labels and extra lines", async () => {
    complete.mockResolvedValue("```\nQuery: from:ada has:attachment\n```\nThis finds mail from Ada.");
    expect(await toSearchQuery("files ada sent me")).toBe("from:ada has:attachment");
  });

  it("throws when the model returns nothing", async () => {
    complete.mockResolvedValue("  \n ");
    await expect(toSearchQuery("anything at all")).rejects.toThrow();
  });
});
