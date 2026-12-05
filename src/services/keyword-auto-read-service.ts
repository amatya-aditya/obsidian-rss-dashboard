import type {
  Feed,
  FeedItem,
  FeedKeywordRulesSettings,
  KeywordFilterRule,
  RssDashboardSettings,
} from "../types/types";
import { KeywordFilterService } from "./keyword-filter-service";

export interface AutoReadArticleUpdate {
  feedUrl: string;
  guid: string;
  changes: Pick<FeedItem, "read" | "autoReadRuleIds">;
}

function replaceRule(
  rules: KeywordFilterRule[],
  candidate: KeywordFilterRule,
): KeywordFilterRule[] {
  const index = rules.findIndex((rule) => rule.id === candidate.id);
  if (index < 0) return [...rules, candidate];
  return rules.map((rule, current) => (current === index ? candidate : rule));
}

function ruleMarker(
  source: "global" | "feed",
  feed: Feed,
  ruleId: string,
): string {
  return source === "global"
    ? `global:${ruleId}`
    : `feed:${feed.feedId ?? feed.url}:${ruleId}`;
}

function itemAlreadyProcessed(item: FeedItem, marker: string): boolean {
  return item.autoReadRuleIds?.includes(marker) === true;
}

export class KeywordAutoReadService {
  /**
   * Counts currently hidden unread matches for the enable confirmation. The
   * optional feed rules are the editor's unsaved copy in the per-feed modal.
   */
  static countCurrentUnreadMatches(
    settings: RssDashboardSettings,
    rule: KeywordFilterRule,
    feedScope?: Feed,
    feedRulesOverride?: FeedKeywordRulesSettings,
  ): number {
    const scopedFeeds = feedScope ? [feedScope] : settings.feeds;
    const globalRules = settings.keywordRules;
    let count = 0;

    for (const feed of scopedFeeds) {
      const candidateFeed =
        feedScope && feedRulesOverride
          ? {
              ...feed,
              keywordRules: {
                ...feedRulesOverride,
                rules: replaceRule(feedRulesOverride.rules, rule),
              },
            }
          : feed;
      const candidateGlobal = feedScope
        ? globalRules
        : {
            ...globalRules,
            rules: replaceRule(globalRules.rules, rule),
          };

      for (const item of feed.items) {
        if (item.read) continue;
        const decision = KeywordFilterService.evaluateForArticle(
          item,
          candidateFeed,
          candidateGlobal,
        );
        const expectedSource = feedScope ? "feed" : "global";
        if (
          decision.excludedBy === expectedSource &&
          decision.excludedByRuleIds?.includes(rule.id)
        ) {
          if (
            !itemAlreadyProcessed(
              item,
              ruleMarker(expectedSource, candidateFeed, rule.id),
            )
          ) {
            count += 1;
          }
        }
      }
    }

    return count;
  }

  /**
   * Plans one-time article-state updates for all enabled hide rules. Filtering
   * stays pure; the caller applies these updates through the article-state
   * persistence boundary.
   */
  static planUpdates(settings: RssDashboardSettings): AutoReadArticleUpdate[] {
    const updates: AutoReadArticleUpdate[] = [];
    for (const feed of settings.feeds) {
      for (const item of feed.items) {
        const decision = KeywordFilterService.evaluateForArticle(
          item,
          feed,
          settings.keywordRules,
        );
        if (decision.included || decision.excludedBy === "none") continue;

        const rules =
          decision.excludedBy === "global"
            ? settings.keywordRules.rules
            : (feed.keywordRules?.rules ?? []);
        const source = decision.excludedBy;
        const matchedAutoRules = rules
          .filter(
            (rule) =>
              rule.type === "exclude" &&
              rule.enabled &&
              rule.autoReadOnMatch === true &&
              decision.excludedByRuleIds?.includes(rule.id),
          )
          .filter(
            (rule) =>
              !itemAlreadyProcessed(item, ruleMarker(source, feed, rule.id)),
          );
        if (matchedAutoRules.length === 0) continue;

        const processed = new Set(item.autoReadRuleIds ?? []);
        let eligibleToRead = false;
        for (const rule of matchedAutoRules) {
          processed.add(ruleMarker(source, feed, rule.id));
          const firstSeenMs = item.firstSeenMs;
          if (
            typeof rule.autoReadAfterMs !== "number" ||
            (typeof firstSeenMs === "number" &&
              firstSeenMs >= rule.autoReadAfterMs)
          ) {
            eligibleToRead = true;
          }
        }

        updates.push({
          feedUrl: feed.url,
          guid: item.guid,
          changes: {
            read: eligibleToRead ? true : item.read,
            autoReadRuleIds: [...processed],
          },
        });
      }
    }
    return updates;
  }
}
