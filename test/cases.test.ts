import {
  allCases,
  caseCategories,
  caseCount,
  caseYears,
  findCase,
  normalizeQuery,
  searchCases,
} from "../src/domain/cases";

describe("case catalog", () => {
  it("ships the complete bounded official index", () => {
    expect(caseCount()).toBe(1457);
    expect(caseYears()).toEqual([2026, 2025]);
    expect(caseCategories()).toHaveLength(6);
    expect(allCases()[0]?.date).toBe("2026-07-27");
    expect(allCases().at(-1)?.date).toBe("2025-01-08");
  });

  it("normalizes full-width text and whitespace", () => {
    expect(normalizeQuery("  令和８（ネ）１００１４  ")).toBe("令和8(ネ)10014");
  });

  it("finds an exact case number", () => {
    const result = searchCases("令和8(ネ)10014");
    expect(result.total).toBeGreaterThan(0);
    expect(result.results[0]?.id).toBe("96853");
    expect(result.results[0]?.title).toBe("損害賠償請求控訴事件");
  });

  it("combines multiple tokens and filters", () => {
    const result = searchCases("著作権 東京地方裁判所", {
      category: "知的財産裁判例",
      year: 2025,
    });
    expect(result.total).toBeGreaterThan(5);
    expect(result.results.every((item) => item.year === 2025)).toBe(true);
    expect(result.results.every((item) => item.category === "知的財産裁判例")).toBe(true);
    expect(result.results.every((item) => item.search_text.includes("著作権"))).toBe(true);
  });

  it("keeps every source link on the official origin", () => {
    for (const item of allCases()) {
      expect(item.detail_url).toMatch(/^https:\/\/www\.courts\.go\.jp\//u);
      expect(item.pdf_url).toMatch(/^https:\/\/www\.courts\.go\.jp\//u);
      expect(findCase(item.id)).toBe(item);
    }
  });
});
