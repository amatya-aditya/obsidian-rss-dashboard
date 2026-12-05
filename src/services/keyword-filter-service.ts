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
}

const WORD_BOUNDARY_CLASS = "A-Za-z0-9_";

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
    if (globalRules.bypassAll) {
      return { included: true, excludedBy: "none" };
    }

    const feedRules = feed?.keywordRules;
    const applyGlobal = this.shouldApplyGlobalFilters(feedRules);

    if (applyGlobal) {
      const globalResult = this.evaluateRulesDecision(
        item,
        globalRules.rules,
        globalRules.includeLogic,
      );
      if (!globalResult.included) {
        return {
          included: false,
          excludedBy: "global",
          ...(globalResult.excludedByRuleId
            ? { excludedByRuleId: globalResult.excludedByRuleId }
            : {}),
          ...(globalResult.excludedByRuleIds
            ? { excludedByRuleIds: globalResult.excludedByRuleIds }
            : {}),
        };
      }
    }

    if (feedRules) {
      const feedResult = this.evaluateRulesDecision(
        item,
        feedRules.rules,
        feedRules.includeLogic,
      );
      if (!feedResult.included) {
        return {
          included: false,
          excludedBy: "feed",
          ...(feedResult.excludedByRuleId
            ? { excludedByRuleId: feedResult.excludedByRuleId }
            : {}),
          ...(feedResult.excludedByRuleIds
            ? { excludedByRuleIds: feedResult.excludedByRuleIds }
            : {}),
        };
      }
    }

    return { included: true, excludedBy: "none" };
  }

  static evaluateRules(
    item: FeedItem,
    rules: KeywordFilterRule[],
    includeLogic: "AND" | "OR",
  ): boolean {
    return this.evaluateRulesDecision(item, rules, includeLogic).included;
  }

  private static evaluateRulesDecision(
    item: FeedItem,
    rules: KeywordFilterRule[],
    includeLogic: "AND" | "OR",
  ): KeywordFilterDecision {
    const activeRules = this.getActiveRules(rules);
    if (activeRules.length === 0) {
      return { included: true, excludedBy: "none" };
    }

    const includeRules = activeRules.filter((rule) => rule.type === "include");
    const excludeRules = activeRules.filter((rule) => rule.type === "exclude");

    if (includeRules.length > 0) {
      const includeMatches = includeRules.map((rule) =>
        this.ruleMatchesArticle(rule, item),
      );
      const includePassed =
        includeLogic === "AND"
          ? includeMatches.every(Boolean)
          : includeMatches.some(Boolean);
      if (!includePassed) {
        return { included: false, excludedBy: "none" };
      }
    }

    const matchingExclusions = excludeRules.filter((rule) =>
      this.ruleMatchesArticle(rule, item),
    );
    if (matchingExclusions.length > 0) {
      return {
        included: false,
        excludedBy: "none",
        excludedByRuleId: matchingExclusions[0]?.id,
        excludedByRuleIds: matchingExclusions.map((rule) => rule.id),
      };
    }

    return { included: true, excludedBy: "none" };
  }

  private static ruleMatchesArticle(
    rule: KeywordFilterRule,
    item: FeedItem,
  ): boolean {
    const sources: string[] = [];
    if (rule.applyToTitle) {
      sources.push(item.title || "");
    }
    if (rule.applyToSummary) {
      // The summary scope matches the preview text the user sees (#888), but
      // resolves from the feed's own fields only: the reader-fetched page
      // description is left out so opening an article cannot change whether
      // the rule matches it.
      sources.push(getArticleFilterSummaryText(item));
    }
    if (rule.applyToContent) {
      sources.push(item.content || item.description || "");
    }
    if (rule.applyToURL) {
      sources.push(item.link || "");
    }

    const keyword = rule.keyword.trim();
    if (!keyword) {
      return false;
    }

    return sources.some((text) =>
      this.matchesText(text, keyword, rule.matchMode),
    );
  }

  private static matchesText(
    text: string,
    keyword: string,
    matchMode: "exact" | "partial",
  ): boolean {
    if (!text) {
      return false;
    }

    if (matchMode === "partial") {
      return text.toLowerCase().includes(keyword.toLowerCase());
    }

    const escapedKeyword = this.escapeRegex(keyword);
    const pattern = new RegExp(
      `(^|[^${WORD_BOUNDARY_CLASS}])${escapedKeyword}(?=$|[^${WORD_BOUNDARY_CLASS}])`,
      "i",
    );
    return pattern.test(text);
  }

  private static escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
}
