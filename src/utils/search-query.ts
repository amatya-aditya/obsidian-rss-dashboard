export interface ParsedSearchQuery {
  raw: string;
  normalized: string;
  terms: string[];
  nonSpaceLength: number;
}

/** Parses the shared literal-and-wildcard syntax used by dashboard searches. */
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

export function isSearchQueryActive(
  query: ParsedSearchQuery,
  minimumNonSpaceLength = 3,
): boolean {
  return query.nonSpaceLength >= minimumNonSpaceLength;
}

/**
 * Matches a literal substring, with `*` standing for any sequence of
 * characters. Prefix mode keeps the sidebar's tag-name matching contract.
 */
export function matchesSearchTerm(
  value: string | null | undefined,
  term: string,
  mode: "contains" | "prefix" = "contains",
): boolean {
  const normalizedTerm = term.toLowerCase();
  if (!normalizedTerm) return true;

  const normalizedValue = (value ?? "").toLowerCase();
  if (!normalizedValue) return false;

  const parts = normalizedTerm.split("*");
  if (parts.length === 1) {
    return mode === "prefix"
      ? normalizedValue.startsWith(normalizedTerm)
      : normalizedValue.includes(normalizedTerm);
  }

  let searchFrom = 0;
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index] ?? "";
    if (!part) continue;

    const matchAt = normalizedValue.indexOf(part, searchFrom);
    if (matchAt < 0 || (mode === "prefix" && index === 0 && matchAt !== 0)) {
      return false;
    }
    searchFrom = matchAt + part.length;
  }

  return true;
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
