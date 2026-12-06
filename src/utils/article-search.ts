import { matchesSearchTerm, parseSearchQuery } from "./search-query";

export type ArticleSearchScope = "page" | "all";

/**
 * The article search's one matching rule. The dashboard's list hides rows with
 * it and the dashboard's select-first action picks the first visible article
 * with it, so a query means the same thing in both places (#1465).
 */
export function articleTitleMatchesSearch(
  title: string,
  query: string,
): boolean {
  const normalized = parseSearchQuery(query).normalized;
  return matchesSearchTerm(title, normalized);
}

export function isArticleSearchActive(query: string): boolean {
  const { nonSpaceLength } = parseSearchQuery(query);
  return nonSpaceLength >= 3;
}
