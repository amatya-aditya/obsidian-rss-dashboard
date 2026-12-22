import type { ParsedArticleSearchQuery } from "../utils/article-search";
import {
  ArticleRegexSearchWorkerRunner,
  type SearchWorkerFactory,
} from "../utils/article-regex-search-worker";
import {
  SidebarSearchService,
  type SidebarSearchQuery,
} from "./sidebar-search-service";

export type SearchExplanationSurface = "sidebar";
export type SearchExplanationGroup = "feeds" | "folders" | "tags";

export interface SearchExplanationTarget {
  key: string;
  value: string;
  group: SearchExplanationGroup;
  /** Plain-search matching is supplied by the owning domain's existing rules. */
  plainMatch: boolean;
  /** Excludes helper values that exist only to explain cross-field plain matches. */
  regexMatch?: boolean;
}

export interface SearchExplanationRequest {
  surface: SearchExplanationSurface;
  query: string;
  targets: SearchExplanationTarget[];
}

export interface SearchExplanationCounts {
  feeds?: number;
  folders?: number;
  tags?: number;
}

export interface SearchExplanationResult {
  state: "complete" | "empty" | "invalid" | "timeout" | "cancelled";
  surface: SearchExplanationSurface;
  query: string;
  mode?: "plain" | "regex";
  pattern?: string;
  flags?: string;
  qualifier?: string;
  targetDomain: string;
  counts?: SearchExplanationCounts;
  message?: string;
}

export interface SearchExplanationDescription {
  state: "ready" | "empty" | "invalid";
  surface: SearchExplanationSurface;
  query: string;
  mode?: "plain" | "regex";
  pattern?: string;
  flags?: string;
  qualifier?: string;
  targetDomain: string;
  message?: string;
}

type ParsedRequest = {
  query: string;
  surface: SearchExplanationSurface;
  expression:
    | ParsedArticleSearchQuery
    | { kind: "invalid"; reason: "invalid-pattern"; message: string };
  qualifier?: string;
  targetDomain: string;
};

const SIDEBAR_TARGET_DOMAINS: Record<SidebarSearchQuery["scope"], string> = {
  all: "Feeds, folders/paths, and tags",
  feeds: "Feeds",
  folders: "Folders and paths",
  tags: "Tags and article tags",
};

function parseRequest(request: SearchExplanationRequest): ParsedRequest {
  const sidebarQuery = SidebarSearchService.parseQuery(request.query);
  const qualifier = request.query.match(/^\s*([a-z]+)\s*:/i)?.[1];
  return {
    query: request.query,
    surface: request.surface,
    expression: sidebarQuery.regex,
    qualifier:
      sidebarQuery.scope !== "all" && qualifier
        ? `${qualifier.toLowerCase()}:`
        : undefined,
    targetDomain: SIDEBAR_TARGET_DOMAINS[sidebarQuery.scope],
  };
}

function countTargets(
  targets: SearchExplanationTarget[],
  matchedKeys: ReadonlySet<string>,
): SearchExplanationCounts {
  const counts: SearchExplanationCounts = { feeds: 0, folders: 0, tags: 0 };
  for (const target of targets) {
    if (!matchedKeys.has(target.key)) continue;
    counts[target.group] = (counts[target.group] ?? 0) + 1;
  }
  return counts;
}

function describeRequest(parsed: ParsedRequest): SearchExplanationDescription {
  const base = {
    surface: parsed.surface,
    query: parsed.query,
    qualifier: parsed.qualifier,
    targetDomain: parsed.targetDomain,
  };
  if (!parsed.query.trim()) {
    return {
      ...base,
      state: "empty",
      message: "Enter a query to see what it matches.",
    };
  }
  if (parsed.expression.kind === "invalid") {
    return {
      ...base,
      state: "invalid",
      mode: "regex",
      message: parsed.expression.message,
    };
  }
  if (parsed.expression.kind === "plain") {
    return { ...base, state: "ready", mode: "plain" };
  }
  return {
    ...base,
    state: "ready",
    mode: "regex",
    pattern: parsed.expression.pattern,
    flags: parsed.expression.flags,
  };
}

export class SearchExplanationService {
  private readonly worker: ArticleRegexSearchWorkerRunner;

  constructor(
    view: Window,
    timeoutMs?: number,
    workerFactory?: SearchWorkerFactory,
  ) {
    this.worker = new ArticleRegexSearchWorkerRunner(
      view,
      timeoutMs,
      workerFactory,
    );
  }

  describe(request: SearchExplanationRequest): SearchExplanationDescription {
    return describeRequest(parseRequest(request));
  }

  async explain(
    request: SearchExplanationRequest,
  ): Promise<SearchExplanationResult> {
    const parsed = parseRequest(request);
    const description = describeRequest(parsed);
    if (description.state === "empty") {
      return { ...description, state: "empty" };
    }
    if (description.state === "invalid") {
      return { ...description, state: "invalid" };
    }
    const { state: _state, ...base } = description;

    if (parsed.expression.kind === "plain") {
      const matchedKeys = new Set(
        request.targets
          .filter((target) => target.plainMatch)
          .map((target) => target.key),
      );
      return {
        ...base,
        state: "complete",
        mode: "plain",
        counts: countTargets(request.targets, matchedKeys),
      };
    }

    if (parsed.expression.kind !== "regex") {
      return {
        ...base,
        state: "invalid",
        mode: "regex",
        message: parsed.expression.message,
      };
    }

    const result = await this.worker.search(
      request.targets
        .filter((target) => target.regexMatch !== false)
        .map(({ key, value }) => ({ key, title: value })),
      parsed.expression.pattern,
      parsed.expression.flags,
    );
    if (result.kind === "cancelled") {
      return { ...base, state: "cancelled", mode: "regex" };
    }
    if (result.kind === "timeout") {
      return {
        ...base,
        state: "timeout",
        mode: "regex",
        pattern: parsed.expression.pattern,
        flags: parsed.expression.flags,
        message:
          "Regular expression evaluation timed out. No count is available.",
      };
    }
    if (result.kind === "invalid") {
      return {
        ...base,
        state: "invalid",
        mode: "regex",
        pattern: parsed.expression.pattern,
        flags: parsed.expression.flags,
        message: `Invalid JavaScript regular expression: ${result.message}`,
      };
    }

    return {
      ...base,
      state: "complete",
      mode: "regex",
      pattern: parsed.expression.pattern,
      flags: parsed.expression.flags,
      counts: countTargets(request.targets, new Set(result.keys)),
    };
  }

  cancel(): void {
    this.worker.cancel();
  }
}
