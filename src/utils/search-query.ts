export interface ParsedSearchQuery {
  raw: string;
  normalized: string;
  terms: string[];
  nonSpaceLength: number;
}

/** Parses a case-insensitive, whitespace-separated literal search query. */
export function parseSearchQuery(query: string): ParsedSearchQuery {
  const raw = query.trim();
  const normalized = raw.toLowerCase();
  return {
    raw,
    normalized,
    terms: normalized.split(/\s+/).filter((term) => term.length > 0),
    nonSpaceLength: normalized.replace(/\s/g, "").length,
  };
}

/** Matches a literal substring or prefix, depending on the search surface. */
export function matchesSearchTerm(
  value: string | null | undefined,
  term: string,
  mode: "contains" | "prefix" = "contains",
): boolean {
  const normalizedTerm = term.toLowerCase();
  if (!normalizedTerm) return true;

  const normalizedValue = (value ?? "").toLowerCase();
  if (!normalizedValue) return false;

  return mode === "prefix"
    ? normalizedValue.startsWith(normalizedTerm)
    : normalizedValue.includes(normalizedTerm);
}

/** Every whitespace-separated query term must match one of the supplied fields. */
export function matchesAllSearchTerms(
  values: string[],
  query: string,
): boolean {
  const terms = parseSearchQuery(query).terms;
  if (terms.length === 0) return true;
  const haystack = values.map((value) => value.toLowerCase()).join(" ");
  return terms.every((term) => matchesSearchTerm(haystack, term));
}
