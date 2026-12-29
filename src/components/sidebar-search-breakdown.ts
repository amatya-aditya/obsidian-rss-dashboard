import {
  SidebarSearchService,
  type SidebarSearchQuery,
} from "../services/sidebar-search-service";
import { describeRegexPattern } from "../utils/article-search-breakdown";

/** What the sidebar's Query breakdown says about the text in the field. */
export interface SidebarSearchDescription {
  /** Which rows a qualifier limits the search to, or null without one. */
  scopeLine: string | null;
  /** How the term or pattern is read, or null when there is none to read. */
  expressionLine: string | null;
  /** Characters the term needs before it filters, or null once it does. */
  minimumLength: number | null;
  /** The regex cannot run. The search error line says why, not the breakdown. */
  invalid: boolean;
}

/** The rows a settled search matched, as the sidebar shows them. */
export interface SidebarSearchCounts {
  feeds: number;
  folders: number;
  tags: number;
  /** Matching feeds the unread setting keeps out of the list. */
  hiddenFeeds: number;
}

function describePlainTerm(
  scope: SidebarSearchQuery["scope"],
  text: string,
): string {
  switch (scope) {
    case "feeds":
      return `feeds whose title or folder path contains every word of “${text}”`;
    case "folders":
      return `folders whose name or path contains every word of “${text}”`;
    case "urls":
      return `feeds whose address contains every word of “${text}”, where * stands for any characters`;
    case "tags":
      return `tags starting with “${text.replace(/^#/, "")}”`;
    default:
      return `feeds and folders containing every word, tags starting with “${text}”`;
  }
}

/**
 * The sidebar's Query breakdown: a plain-language reading of the typed query.
 * It only parses, so it can follow every keystroke (#2090).
 */
export function describeSidebarSearchDraft(
  draft: string,
): SidebarSearchDescription {
  const query = SidebarSearchService.parseQuery(draft);
  const description: SidebarSearchDescription = {
    scopeLine:
      query.scope === "all"
        ? null
        : `Searches ${query.scope === "urls" ? "feed addresses" : query.scope} only.`,
    expressionLine: null,
    minimumLength: null,
    invalid: query.regex.kind === "invalid",
  };
  if (!query.raw || query.regex.kind === "invalid") return description;

  if (query.regex.kind === "regex") {
    description.expressionLine = describeRegexPattern(
      query.regex.pattern,
      query.regex.flags,
    );
  } else if (query.term) {
    description.expressionLine = `Plain text, ignoring case: ${describePlainTerm(query.scope, query.regex.query)}.`;
  }
  if (!SidebarSearchService.isActive(query)) {
    description.minimumLength = SidebarSearchService.minimumLength(query);
  }
  return description;
}

function pluralize(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function formatSidebarSearchCounts(counts: SidebarSearchCounts): string {
  const shown = [
    pluralize(counts.feeds, "feed"),
    pluralize(counts.folders, "folder"),
    pluralize(counts.tags, "tag"),
  ].join(", ");
  return counts.hiddenFeeds > 0
    ? `${shown}; ${pluralize(counts.hiddenFeeds, "more feed")} hidden`
    : shown;
}
