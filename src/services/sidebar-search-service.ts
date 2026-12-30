import type { Feed, Folder, Tag } from "../types/types";
import { parseArticleSearchQuery } from "../utils/article-search";
import type { ArticleRegexSearchEntry } from "../utils/article-regex-search-worker";
import { collectFolderPaths } from "../utils/folder-paths";
import {
  matchesAllSearchTerms,
  matchesSearchTerm,
  parseSearchQuery,
} from "../utils/search-query";

export type SidebarSearchScope = "all" | "feeds" | "folders" | "tags" | "urls";
type SidebarSearchExpression =
  | ReturnType<typeof parseArticleSearchQuery>
  | { kind: "invalid"; reason: "invalid-pattern"; message: string };

export interface SidebarSearchQuery {
  raw: string;
  term: string;
  scope: SidebarSearchScope;
  regex: SidebarSearchExpression;
}

export interface SidebarSearchMatches {
  /** Available tag rows whose names match the query prefix. */
  matchingTags: Tag[];
  /** Folder paths that match directly, not ancestors shown only for context. */
  directFolderPaths: string[];
  /** Every feed the query reaches, including feeds hidden by display settings. */
  matchingFeedUrls: Set<string>;
}

export interface SidebarSearchValue {
  key: string;
  value: string;
  group: "feeds" | "folders" | "tags";
}

const SCOPE_PREFIXES: Record<string, SidebarSearchScope> = {
  feed: "feeds",
  feeds: "feeds",
  folder: "folders",
  folders: "folders",
  path: "folders",
  tag: "tags",
  tags: "tags",
  url: "urls",
};

function getArticleTagNames(feed: Feed): string[] {
  const names = new Set<string>();
  for (const item of feed.items) {
    for (const tag of item.tags ?? []) names.add(tag.name);
  }
  return [...names];
}

export class SidebarSearchService {
  static parseQuery(rawQuery: string): SidebarSearchQuery {
    const raw = rawQuery.trim();
    if (!raw) {
      return this.parseTerm(raw, "", "all");
    }

    const match = raw.match(/^([a-z]+)\s*:\s*(.*)$/i);
    if (!match) {
      return this.parseTerm(raw, raw, "all");
    }

    const prefix = match[1]?.toLowerCase() ?? "";
    const scope = SCOPE_PREFIXES[prefix];
    if (!scope) {
      return this.parseTerm(raw, raw, "all");
    }

    return this.parseTerm(raw, match[2] || "", scope);
  }

  private static parseTerm(
    raw: string,
    rawTerm: string,
    scope: SidebarSearchScope,
  ): SidebarSearchQuery {
    const regex = parseArticleSearchQuery(rawTerm);
    let validatedRegex: SidebarSearchExpression = regex;
    if (regex.kind === "regex") {
      try {
        // Compilation does not evaluate the pattern. Matching remains in the
        // terminable worker, while syntax errors can be reported below the
        // live-search activation threshold.
        new RegExp(regex.pattern, regex.flags);
      } catch (error) {
        validatedRegex = {
          kind: "invalid",
          reason: "invalid-pattern",
          message:
            error instanceof Error
              ? error.message
              : "Invalid regular expression pattern.",
        };
      }
    }
    const normalizedRegex =
      validatedRegex.kind === "invalid" &&
      validatedRegex.reason === "empty-pattern"
        ? {
            ...validatedRegex,
            message:
              "Enter a pattern between the slashes. Use /^$/ to match an empty value.",
          }
        : validatedRegex;
    const normalizedTerm = parseSearchQuery(
      regex.kind === "plain" ? regex.query : "",
    ).normalized;
    return {
      raw,
      term:
        validatedRegex.kind === "regex"
          ? validatedRegex.pattern
          : scope === "tags"
            ? normalizedTerm.replace(/^#/, "")
            : normalizedTerm,
      scope,
      regex: normalizedRegex,
    };
  }

  /** The term or pattern length at which a query starts filtering. */
  static minimumLength(query: SidebarSearchQuery): number {
    return query.scope === "all" ? 3 : 1;
  }

  /**
   * A plain query filters at three characters; a qualified query filters at
   * one. Blank input, a bare qualifier, and a bare tag hash are inactive.
   */
  static isActive(query: SidebarSearchQuery): boolean {
    if (query.regex.kind === "invalid") return false;
    if (query.regex.kind === "regex") {
      return query.regex.pattern.length >= this.minimumLength(query);
    }
    if (!query.term) return false;
    return query.term.length >= this.minimumLength(query);
  }

  static matchesFeed(
    query: SidebarSearchQuery,
    feedTitle: string,
    feedFolderPath = "",
  ): boolean {
    if (query.regex.kind !== "plain") return false;
    if (!query.term) return true;
    if (query.scope !== "all" && query.scope !== "feeds") return false;
    return this.matchesAllTokens([feedTitle, feedFolderPath], query.term);
  }

  static matchesFolder(
    query: SidebarSearchQuery,
    folderName: string,
    folderPath = "",
  ): boolean {
    if (query.regex.kind !== "plain") return false;
    if (!query.term) return true;
    if (query.scope !== "all" && query.scope !== "folders") return false;
    return this.matchesAllTokens([folderName, folderPath], query.term);
  }

  static matchesTag(query: SidebarSearchQuery, tagName: string): boolean {
    if (query.regex.kind !== "plain") return false;
    if (!query.term) return true;
    if (query.scope !== "all" && query.scope !== "tags") return false;
    return matchesSearchTerm(tagName, query.term, "prefix");
  }

  /**
   * Resolves one query into the tag rows, direct folders, and distinct feeds
   * it reaches. Ancestor folders are left to the caller's rendering.
   */
  static summarize(
    query: SidebarSearchQuery,
    feeds: Feed[],
    folders: Folder[],
    availableTags: Tag[],
  ): SidebarSearchMatches {
    if (query.regex.kind !== "plain" || !this.isActive(query)) {
      return {
        matchingTags: [],
        directFolderPaths: [],
        matchingFeedUrls: new Set<string>(),
      };
    }

    const matchingTags =
      query.scope === "all" || query.scope === "tags"
        ? availableTags.filter((tag) => this.matchesTag(query, tag.name))
        : [];

    const directFolderPaths =
      query.scope === "all" || query.scope === "folders"
        ? collectFolderPaths(folders, { sort: false }).filter((path) => {
            const name = path.slice(path.lastIndexOf("/") + 1);
            return this.matchesFolder(query, name, path);
          })
        : [];

    const matchingFeedUrls = new Set<string>();
    for (const feed of feeds) {
      if (this.feedMatchesQuery(query, feed, directFolderPaths) && feed.url) {
        matchingFeedUrls.add(feed.url);
      }
    }

    return { matchingTags, directFolderPaths, matchingFeedUrls };
  }

  /** Builds one worker entry for each Sidebar value that regex may match. */
  static createRegexEntries(
    query: SidebarSearchQuery,
    feeds: Feed[],
    folders: Folder[],
    availableTags: Tag[],
  ): ArticleRegexSearchEntry[] {
    if (query.regex.kind !== "regex") return [];
    return this.createSearchValues(query, feeds, folders, availableTags).map(
      ({ key, value }) => ({ key, title: value }),
    );
  }

  /** Builds a snapshot of each local value the current query may search. */
  static createSearchValues(
    query: SidebarSearchQuery,
    feeds: Feed[],
    folders: Folder[],
    availableTags: Tag[],
  ): SidebarSearchValue[] {
    const values: SidebarSearchValue[] = [];
    const add = (
      key: string,
      value: string,
      group: SidebarSearchValue["group"],
    ): void => {
      values.push({ key, value, group });
    };

    if (query.scope === "all" || query.scope === "tags") {
      availableTags.forEach((tag, index) =>
        add(`tag:${index}`, tag.name, "tags"),
      );
      feeds.forEach((feed, feedIndex) => {
        getArticleTagNames(feed).forEach((name, tagIndex) => {
          add(`article-tag:${feedIndex}:${tagIndex}`, name, "tags");
        });
      });
    }

    if (query.scope === "all" || query.scope === "folders") {
      collectFolderPaths(folders, { sort: false }).forEach((path, index) => {
        add(
          `folder:${index}:name`,
          path.slice(path.lastIndexOf("/") + 1),
          "folders",
        );
        add(`folder:${index}:path`, path, "folders");
      });
    }

    if (query.scope === "urls") {
      feeds.forEach((feed, index) => {
        add(`feed:${index}:url`, feed.url, "feeds");
      });
    }

    if (query.scope === "all" || query.scope === "feeds") {
      feeds.forEach((feed, index) => {
        add(`feed:${index}:title`, feed.title, "feeds");
        if (feed.folder) add(`feed:${index}:path`, feed.folder, "feeds");
      });
    }

    return values;
  }

  /** Resolves matched worker keys into the same result groups as plain search. */
  static summarizeRegex(
    query: SidebarSearchQuery,
    matchingKeys: ReadonlySet<string>,
    feeds: Feed[],
    folders: Folder[],
    availableTags: Tag[],
  ): SidebarSearchMatches {
    if (query.regex.kind !== "regex" || !this.isActive(query)) {
      return {
        matchingTags: [],
        directFolderPaths: [],
        matchingFeedUrls: new Set<string>(),
      };
    }

    const matchingTags =
      query.scope === "all" || query.scope === "tags"
        ? availableTags.filter((_tag, index) =>
            matchingKeys.has(`tag:${index}`),
          )
        : [];

    const folderPaths = collectFolderPaths(folders, { sort: false });
    const directFolderPaths =
      query.scope === "all" || query.scope === "folders"
        ? folderPaths.filter(
            (_path, index) =>
              matchingKeys.has(`folder:${index}:name`) ||
              matchingKeys.has(`folder:${index}:path`),
          )
        : [];
    const matchingFeedUrls = new Set<string>();

    feeds.forEach((feed, feedIndex) => {
      if (!feed.url) return;
      const matchesFeedValue =
        (query.scope === "all" || query.scope === "feeds") &&
        (matchingKeys.has(`feed:${feedIndex}:title`) ||
          matchingKeys.has(`feed:${feedIndex}:path`));
      const matchesArticleTag =
        (query.scope === "all" || query.scope === "tags") &&
        getArticleTagNames(feed).some((_name, tagIndex) =>
          matchingKeys.has(`article-tag:${feedIndex}:${tagIndex}`),
        );
      const matchesAddress =
        query.scope === "urls" && matchingKeys.has(`feed:${feedIndex}:url`);
      const folderPath = feed.folder ?? "";
      const inMatchedFolder =
        (query.scope === "all" || query.scope === "folders") &&
        directFolderPaths.some(
          (path) => folderPath === path || folderPath.startsWith(`${path}/`),
        );

      if (
        matchesFeedValue ||
        matchesArticleTag ||
        inMatchedFolder ||
        matchesAddress
      ) {
        matchingFeedUrls.add(feed.url);
      }
    });

    return { matchingTags, directFolderPaths, matchingFeedUrls };
  }

  private static feedMatchesQuery(
    query: SidebarSearchQuery,
    feed: Feed,
    directFolderPaths: string[],
  ): boolean {
    const folderPath = feed.folder ?? "";
    const isInMatchedFolder = directFolderPaths.some(
      (path) => folderPath === path || folderPath.startsWith(`${path}/`),
    );

    const hasMatchingTag =
      query.scope === "all" || query.scope === "tags"
        ? feed.items.some((item) =>
            item.tags?.some((tag) => this.matchesTag(query, tag.name)),
          )
        : false;

    switch (query.scope) {
      case "urls":
        return this.matchesUrl(query, feed.url);
      case "tags":
        return hasMatchingTag;
      case "folders":
        return isInMatchedFolder;
      case "feeds":
        return this.matchesFeed(query, feed.title, folderPath);
      case "all":
        return (
          this.matchesFeed(query, feed.title, folderPath) ||
          hasMatchingTag ||
          isInMatchedFolder
        );
    }
  }

  /** Every word must appear in the address; `*` stands for any characters. */
  private static matchesUrl(query: SidebarSearchQuery, url: string): boolean {
    const address = url.toLowerCase();
    return parseSearchQuery(query.term).terms.every((term) => {
      let from = 0;
      return term.split("*").every((part) => {
        const at = address.indexOf(part, from);
        from = at + part.length;
        return at !== -1;
      });
    });
  }

  private static matchesAllTokens(targets: string[], term: string): boolean {
    return matchesAllSearchTerms(targets, term);
  }
}
