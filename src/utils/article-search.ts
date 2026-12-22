import { matchesSearchTerm, parseSearchQuery } from "./search-query";

export type ArticleSearchScope = "page" | "all";

export const ARTICLE_SEARCH_REGEX_MAX_LENGTH = 256;
const SUPPORTED_REGEX_FLAGS = new Set(["i", "m", "s", "u"]);

export type InvalidArticleSearchReason =
  | "empty-pattern"
  | "unsupported-flags"
  | "duplicate-flags"
  | "pattern-too-long";

export type ParsedArticleSearchQuery =
  | { kind: "plain"; query: string }
  | { kind: "regex"; pattern: string; flags: string }
  | {
      kind: "invalid";
      reason: InvalidArticleSearchReason;
      message: string;
    };

/** Parses a complete slash-delimited JavaScript regex without rewriting it. */
export function parseArticleSearchQuery(
  query: string,
): ParsedArticleSearchQuery {
  const raw = query.trim();
  if (!raw.startsWith("/")) return { kind: "plain", query: raw };

  let escaped = false;
  let closingSlash = -1;
  for (let index = 1; index < raw.length; index += 1) {
    const character = raw[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (character === "/") {
      closingSlash = index;
      break;
    }
  }

  if (closingSlash < 0) return { kind: "plain", query: raw };
  const pattern = raw.slice(1, closingSlash);
  if (pattern.length === 0) {
    return {
      kind: "invalid",
      reason: "empty-pattern",
      message:
        "Enter a pattern between the slashes. Use /^$/ to match an empty title.",
    };
  }
  if (pattern.length > ARTICLE_SEARCH_REGEX_MAX_LENGTH) {
    return {
      kind: "invalid",
      reason: "pattern-too-long",
      message: `Regular expression patterns may contain at most ${ARTICLE_SEARCH_REGEX_MAX_LENGTH} UTF-16 code units.`,
    };
  }
  const flags = raw.slice(closingSlash + 1);
  const unsupportedFlags = [...new Set(flags)].filter(
    (flag) => !SUPPORTED_REGEX_FLAGS.has(flag),
  );
  if (unsupportedFlags.length > 0) {
    return {
      kind: "invalid",
      reason: "unsupported-flags",
      message: `Unsupported regular expression flags: ${unsupportedFlags.join(" ")}. Use i, m, s, or u.`,
    };
  }
  if (new Set(flags).size !== flags.length) {
    return {
      kind: "invalid",
      reason: "duplicate-flags",
      message: "Regular expression flags cannot be repeated.",
    };
  }
  return {
    kind: "regex",
    pattern,
    flags,
  };
}

export function articleSearchKey(feedUrl: string, guid: string): string {
  return `${feedUrl}\u0000${guid}`;
}

/**
 * The article search's one matching rule. The dashboard's list hides rows with
 * it and the dashboard's select-first action picks the first visible article
 * with it, so a query means the same thing in both places (#1465).
 *
 * Match case applies to plain text only: a regex keeps its own flags, and is
 * matched by the regex worker, never here (#1927).
 */
export function articleTitleMatchesSearch(
  title: string,
  query: string,
  matchCase = false,
): boolean {
  const parsed = parseArticleSearchQuery(query);
  if (parsed.kind !== "plain") return false;
  if (matchCase) return (title ?? "").includes(parsed.query);
  const normalized = parseSearchQuery(parsed.query).normalized;
  return matchesSearchTerm(title, normalized);
}

export function isArticleSearchActive(query: string): boolean {
  return parseSearchQuery(query).nonSpaceLength > 0;
}

/** The reader-facing name of a search scope. */
export function articleSearchScopeLabel(scope: ArticleSearchScope): string {
  return scope === "all" ? "All articles" : "This page";
}

/**
 * One sentence for the search's result state. The visible filter row and the
 * live region that announces it both read it, so what a screen reader hears is
 * the text the same state shows (#1931).
 */
export function formatArticleSearchResult(
  query: string,
  scope: ArticleSearchScope,
  matchCount: number,
): string {
  const count =
    matchCount === 0
      ? "no matches"
      : `${matchCount} ${matchCount === 1 ? "match" : "matches"}`;
  return `Search “${query.trim()}” in ${articleSearchScopeLabel(scope)}: ${count}`;
}
