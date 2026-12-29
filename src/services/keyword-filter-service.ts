import {
  Feed,
  FeedItem,
  FeedKeywordRulesSettings,
  GlobalKeywordRulesSettings,
  KeywordFilterRule,
} from "../types/types";
import { getArticleFilterSummaryText } from "../utils/article-preview-utils";

export type RuleMatchSource = "global" | "feed" | "none";

export interface KeywordFilterDecision {
  included: boolean;
  excludedBy: RuleMatchSource;
  /** Exclusion rule responsible for hiding this article, when applicable. */
  excludedByRuleId?: string;
  /** All matching exclusions at the level that hid this article. */
  excludedByRuleIds?: string[];
  /** The include rules it does not match, when that is what hid this article. */
  missedIncludeRuleIds?: string[];
}

const INCLUDED: KeywordFilterDecision = { included: true, excludedBy: "none" };

const WORD_BOUNDARY_CLASS = "A-Za-z0-9_";

/** The text of one article as the rules read it. */
interface ArticleText {
  title: string;
  link: string;
  summary: string;
  description: string;
  content: string;
  /** Built on the first rule that needs it: it converts HTML to text. */
  preview?: string;
}

function readArticleText(item: FeedItem): ArticleText {
  return {
    title: item.title || "",
    link: item.link || "",
    summary: item.summary || "",
    description: item.description || "",
    content: item.content || "",
  };
}

function isSameText(a: ArticleText, b: ArticleText): boolean {
  return (
    a.title === b.title &&
    a.link === b.link &&
    a.summary === b.summary &&
    a.description === b.description &&
    a.content === b.content
  );
}

interface CachedDecision {
  text: ArticleText;
  rulesKey: string;
  decision: KeywordFilterDecision;
}

/**
 * Remembers what the rules decided for each article (#2381). An entry holds
 * the article's text and the rules it was worked out from, and is used only
 * while both are the same, so nothing has to clear it after a change. The
 * article scope hands out new copies of every article on each call, so the key
 * is the article's identity, not the object.
 */
export class KeywordDecisionCache {
  private readonly entries = new Map<string, CachedDecision>();

  get size(): number {
    return this.entries.size;
  }

  static keyOf(feedUrl: string | undefined, item: FeedItem): string {
    return `${feedUrl ?? ""}\n${item.guid || item.link}`;
  }

  get(key: string): CachedDecision | undefined {
    return this.entries.get(key);
  }

  set(key: string, entry: CachedDecision): void {
    this.entries.set(key, entry);
  }

  /** Drops articles that are gone, once they are a third of the cache. */
  prune(feeds: readonly Feed[]): void {
    const total = feeds.reduce((sum, feed) => sum + feed.items.length, 0);
    if (this.entries.size <= total * 1.5) return;
    const live = new Set(
      feeds.flatMap((feed) =>
        feed.items.map((item) => KeywordDecisionCache.keyOf(feed.url, item)),
      ),
    );
    for (const key of this.entries.keys()) {
      if (!live.has(key)) this.entries.delete(key);
    }
  }
}

interface PreparedRule {
  rule: KeywordFilterRule;
  matches: (text: string) => boolean;
}

interface PreparedRules {
  key: string;
  includeLogic: "AND" | "OR";
  includeRules: PreparedRule[];
  excludeRules: PreparedRule[];
}

/**
 * Checks many articles against the current rules, preparing each rule once.
 * It reads the rules when it first needs them, so make a new one for each pass
 * and do not keep it.
 */
export class KeywordRuleEvaluator {
  private readonly preparedFeedRules = new Map<
    FeedKeywordRulesSettings | undefined,
    { key: string; global: PreparedRules | null; feed: PreparedRules | null }
  >();
  private preparedGlobalRules: PreparedRules | null = null;

  constructor(
    private readonly globalRules: GlobalKeywordRulesSettings,
    private readonly cache?: KeywordDecisionCache,
  ) {}

  evaluate(item: FeedItem, feed: Feed | undefined): KeywordFilterDecision {
    if (this.globalRules.bypassAll) return INCLUDED;

    const rules = this.getRulesFor(feed?.keywordRules);
    if (!rules.global && !rules.feed) return INCLUDED;

    let text = readArticleText(item);
    if (!this.cache) return decide(item, text, rules);

    const key = KeywordDecisionCache.keyOf(item.feedUrl, item);
    const cached = this.cache.get(key);
    if (cached && isSameText(cached.text, text)) {
      if (cached.rulesKey === rules.key) return cached.decision;
      // Other rules read the same text, so keep its preview.
      text = cached.text;
    }
    const decision = decide(item, text, rules);
    this.cache.set(key, { text, rulesKey: rules.key, decision });
    return decision;
  }

  private getRulesFor(feedRules: FeedKeywordRulesSettings | undefined) {
    const known = this.preparedFeedRules.get(feedRules);
    if (known) return known;

    const usesGlobal = KeywordFilterService.shouldApplyGlobalFilters(feedRules);
    if (usesGlobal) this.preparedGlobalRules ??= prepareRules(this.globalRules);
    const global = usesGlobal ? this.preparedGlobalRules : null;
    const feed = feedRules ? prepareRules(feedRules) : null;
    const rules = {
      key: JSON.stringify([global?.key, feed?.key]),
      global: hasRules(global) ? global : null,
      feed: hasRules(feed) ? feed : null,
    };
    this.preparedFeedRules.set(feedRules, rules);
    return rules;
  }
}

function hasRules(rules: PreparedRules | null): boolean {
  return (
    rules !== null && rules.includeRules.length + rules.excludeRules.length > 0
  );
}

function prepareRules(
  settings: Pick<GlobalKeywordRulesSettings, "rules" | "includeLogic">,
): PreparedRules {
  const active = KeywordFilterService.getActiveRules(settings.rules);
  const prepare = (type: KeywordFilterRule["type"]): PreparedRule[] =>
    active
      .filter((rule) => rule.type === type)
      .map((rule) => ({
        rule,
        matches: createMatcher(rule.keyword.trim(), rule.matchMode),
      }));
  return {
    // Everything a decision depends on.
    key: JSON.stringify([
      settings.includeLogic,
      ...active.map((rule) => [
        rule.id,
        rule.type,
        rule.keyword.trim(),
        rule.matchMode,
        !!rule.applyToTitle,
        !!rule.applyToSummary,
        !!rule.applyToContent,
        !!rule.applyToURL,
      ]),
    ]),
    includeLogic: settings.includeLogic,
    includeRules: prepare("include"),
    excludeRules: prepare("exclude"),
  };
}

function createMatcher(
  keyword: string,
  matchMode: KeywordFilterRule["matchMode"],
): (text: string) => boolean {
  if (matchMode === "partial") {
    const lowerKeyword = keyword.toLowerCase();
    return (text) => text.toLowerCase().includes(lowerKeyword);
  }
  const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `(^|[^${WORD_BOUNDARY_CLASS}])${escapedKeyword}(?=$|[^${WORD_BOUNDARY_CLASS}])`,
    "i",
  );
  return (text) => pattern.test(text);
}

function decide(
  item: FeedItem,
  text: ArticleText,
  rules: { global: PreparedRules | null; feed: PreparedRules | null },
): KeywordFilterDecision {
  for (const source of ["global", "feed"] as const) {
    const level = rules[source];
    const hidden = level && findHidingRules(item, text, level);
    if (hidden) return { included: false, excludedBy: source, ...hidden };
  }
  return INCLUDED;
}

/** The rules of one level that hide this article, or null when none do. */
function findHidingRules(
  item: FeedItem,
  text: ArticleText,
  { includeLogic, includeRules, excludeRules }: PreparedRules,
): Omit<KeywordFilterDecision, "included" | "excludedBy"> | null {
  const missed = includeRules.filter(
    (entry) => !ruleMatchesArticle(entry, item, text),
  );
  const includePassed =
    missed.length === 0 ||
    (includeLogic !== "AND" && missed.length < includeRules.length);
  if (!includePassed) {
    return { missedIncludeRuleIds: missed.map(({ rule }) => rule.id) };
  }

  const matching = excludeRules.filter((entry) =>
    ruleMatchesArticle(entry, item, text),
  );
  if (matching.length === 0) return null;
  return {
    excludedByRuleId: matching[0]?.rule.id,
    excludedByRuleIds: matching.map(({ rule }) => rule.id),
  };
}

function ruleMatchesArticle(
  { rule, matches }: PreparedRule,
  item: FeedItem,
  text: ArticleText,
): boolean {
  if (rule.applyToTitle && matches(text.title)) return true;
  if (rule.applyToURL && matches(text.link)) return true;
  if (rule.applyToContent && matches(text.content || text.description)) {
    return true;
  }
  if (!rule.applyToSummary) return false;
  // The summary scope matches the preview text the user sees (#888), but
  // resolves from the feed's own fields only: the reader-fetched page
  // description is left out so opening an article cannot change whether
  // the rule matches it.
  text.preview ??= getArticleFilterSummaryText(item);
  return matches(text.preview);
}

export class KeywordFilterService {
  static hasActiveRules(rules: KeywordFilterRule[]): boolean {
    return this.getActiveRules(rules).length > 0;
  }

  static getActiveRules(rules: KeywordFilterRule[]): KeywordFilterRule[] {
    return rules.filter((rule) => {
      if (!rule.enabled) {
        return false;
      }

      if (!rule.keyword || !rule.keyword.trim()) {
        return false;
      }

      return !!(
        rule.applyToTitle ||
        rule.applyToSummary ||
        rule.applyToContent ||
        rule.applyToURL
      );
    });
  }

  static shouldApplyGlobalFilters(
    feedRules: FeedKeywordRulesSettings | undefined,
  ): boolean {
    return !feedRules?.overrideGlobalRules;
  }

  static evaluateForArticle(
    item: FeedItem,
    feed: Feed | undefined,
    globalRules: GlobalKeywordRulesSettings,
  ): KeywordFilterDecision {
    return new KeywordRuleEvaluator(globalRules).evaluate(item, feed);
  }

  static evaluateRules(
    item: FeedItem,
    rules: KeywordFilterRule[],
    includeLogic: "AND" | "OR",
  ): boolean {
    return new KeywordRuleEvaluator({
      rules,
      includeLogic,
      bypassAll: false,
    }).evaluate(item, undefined).included;
  }
}
