import rawCases from "../generated/cases.json";

export type CaseRecord = {
  id: string;
  category: string;
  case_number: string;
  title: string;
  date: string;
  japanese_date: string;
  year: number;
  court: string;
  result: string;
  attributes: string[];
  detail_url: string;
  pdf_url: string;
  search_text: string;
};

export type CaseFilters = {
  category?: string;
  year?: number;
};

const cases = rawCases as CaseRecord[];
const byId = new Map(cases.map((item) => [item.id, item]));

export const normalizeQuery = (value: string) =>
  value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("ja-JP").slice(0, 100);

const tokens = (value: string) => normalizeQuery(value).split(" ").filter(Boolean);

export const searchCases = (query: string, filters: CaseFilters = {}, limit = 40) => {
  const needles = tokens(query);
  const matches = cases.filter((item) => {
    if (filters.category && item.category !== filters.category) return false;
    if (filters.year && item.year !== filters.year) return false;
    return needles.every((needle) => item.search_text.includes(needle));
  });
  return { results: matches.slice(0, limit), total: matches.length };
};

export const findCase = (id: string) => byId.get(id);
export const latestCases = (limit = 12) => cases.slice(0, limit);
export const allCases = () => cases;
export const caseCount = () => cases.length;
export const caseCategories = () => [...new Set(cases.map((item) => item.category))].sort();
export const caseYears = () => [...new Set(cases.map((item) => item.year))].sort((a, b) => b - a);
