import { parseArticleSearchQuery } from "./article-search";
import { findPatternSyntaxError } from "./article-regex-search-worker";

/** The Search draft the Query breakdown describes. */
export interface ArticleSearchDraft {
  query: string;
  matchCase: boolean;
}

const REGEX_EXAMPLES =
  "JavaScript regex examples: /^OpenAI/i and /podcast|video/.";
const MATCH_CASE_ENABLED =
  "Match case is enabled: plain text must match upper and lower case.";

function describeRegexCase(flags: string): string {
  const caseRule = flags.includes("i") ? "ignores case" : "case-sensitive";
  return flags ? `flags ${flags} (${caseRule})` : `no flags (${caseRule})`;
}

/** One line for a valid regex, shared with the sidebar's Query breakdown. */
export function describeRegexPattern(pattern: string, flags: string): string {
  return `Regex: pattern ${pattern}, ${describeRegexCase(flags)}.`;
}

function describeExpression(draft: ArticleSearchDraft): string[] {
  if (!draft.query.trim()) {
    return draft.matchCase
      ? [REGEX_EXAMPLES, MATCH_CASE_ENABLED]
      : [REGEX_EXAMPLES];
  }

  const parsed = parseArticleSearchQuery(draft.query);
  if (parsed.kind === "invalid") return [parsed.message];
  if (parsed.kind === "plain") {
    const caseRule = draft.matchCase ? "matching case" : "ignoring case";
    return [`Plain text: titles containing “${parsed.query}”, ${caseRule}.`];
  }

  // Compiling reads only the syntax and cannot hang, so a draft's syntax error
  // shows before it is submitted; matching stays in the worker.
  const syntaxError = findPatternSyntaxError(parsed.pattern, parsed.flags);
  if (syntaxError !== null) {
    return [`Invalid JavaScript regular expression: ${syntaxError}`];
  }
  const lines = [describeRegexPattern(parsed.pattern, parsed.flags)];
  if (draft.matchCase) {
    lines.push("Match case doesn't apply to regex; its flags decide case.");
  }
  return lines;
}

/**
 * The Query breakdown: a plain-language reading of the Search draft, one line
 * per fact. The scope is left out: the Search in: row below it already shows
 * it. It counts nothing and changes no results (#1927).
 */
export function describeArticleSearchDraft(
  draft: ArticleSearchDraft,
): string[] {
  return describeExpression(draft);
}
