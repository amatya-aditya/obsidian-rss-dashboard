import type { KeywordFilterRule } from "../types/types";

export interface TooltipRules {
  includeLogic: "AND" | "OR";
  rules: KeywordFilterRule[];
}

export interface TooltipFeedRules extends TooltipRules {
  feedUrl: string;
  feedTitle: string;
}

export interface KeywordRulesTooltipInput {
  global: TooltipRules;
  /** The feeds in view that have rules of their own. */
  feeds: TooltipFeedRules[];
  /** Every rule that is on, also of feeds outside the view. */
  enabledRules: number;
  /** How many articles each rule hides, or null while the rules are bypassed. */
  hiddenPerRule: RuleHideCounts | null;
}

/** Counts, for each rule, the articles in view that it hides (#2382). */
export class RuleHideCounts {
  private readonly counts = new Map<string, number>();

  /** Leave out the feed for a global rule. */
  add(ruleIds: readonly string[], feedUrl?: string): void {
    for (const id of new Set(ruleIds)) {
      const key = ruleKey(id, feedUrl);
      this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    }
  }

  get(ruleId: string, feedUrl?: string): number {
    return this.counts.get(ruleKey(ruleId, feedUrl)) ?? 0;
  }
}

function ruleKey(ruleId: string, feedUrl?: string): string {
  return JSON.stringify([ruleId, feedUrl]);
}

/** The hover text of the status bar's keyword rules item. */
export function buildKeywordRulesTooltip(
  input: KeywordRulesTooltipInput,
): string {
  const { global, feeds, hiddenPerRule } = input;
  if (global.rules.length === 0 && feeds.length === 0) return "";

  const describe = (rule: KeywordFilterRule, feedUrl?: string): string => {
    const type = rule.type === "include" ? "Include" : "Exclude";
    const text = `${type} "${rule.keyword.trim()}"`;
    return hiddenPerRule
      ? `${text}: ${hiddenPerRule.get(rule.id, feedUrl)}`
      : text;
  };

  // Obsidian centers and wraps this text, so each rule is one short line.
  const sections: string[][] = [];
  if (!hiddenPerRule) sections.push(["Bypass keyword rules is enabled."]);
  if (global.rules.length > 0) {
    sections.push([
      describeHeading("Global rules", global),
      ...global.rules.map((rule) => describe(rule)),
    ]);
  }
  for (const feed of feeds) {
    sections.push([
      describeHeading(`Rules of ${feed.feedTitle}`, feed),
      ...feed.rules.map((rule) => describe(rule, feed.feedUrl)),
    ]);
  }
  const listed = [global, ...feeds].reduce(
    (sum, { rules }) => sum + rules.length,
    0,
  );
  if (input.enabledRules > listed) {
    sections.push([
      `Rules of feeds not in view: ${input.enabledRules - listed}`,
    ]);
  }
  return sections.map((lines) => lines.join("\n")).join("\n\n");
}

/** The include logic matters only from the second include rule on. */
function describeHeading(name: string, { rules, includeLogic }: TooltipRules) {
  const includes = rules.filter((rule) => rule.type === "include").length;
  return includes > 1 ? `${name} (include logic: ${includeLogic})` : name;
}
