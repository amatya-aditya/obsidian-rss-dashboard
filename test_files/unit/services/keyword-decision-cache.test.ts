import { afterEach, describe, expect, it, vi } from "vitest";
import {
  KeywordDecisionCache,
  KeywordFilterService,
  KeywordRuleEvaluator,
} from "../../../src/services/keyword-filter-service";
import type {
  Feed,
  FeedItem,
  GlobalKeywordRulesSettings,
  KeywordFilterRule,
} from "../../../src/types/types";

const FEED_URL = "https://example.com/feed.xml";

function rule(
  id: string,
  keyword: string,
  extra: Partial<KeywordFilterRule> = {},
): KeywordFilterRule {
  return {
    id,
    keyword,
    type: "exclude",
    matchMode: "partial",
    applyToTitle: true,
    applyToSummary: true,
    applyToContent: true,
    applyToURL: false,
    enabled: true,
    createdAt: 0,
    ...extra,
  };
}

interface Setup {
  item: FeedItem;
  feed: Feed;
  globalRules: GlobalKeywordRulesSettings;
}

/** An article about "energy" that no rule hides. */
function setup(): Setup {
  const item: FeedItem = {
    title: "Energy news",
    link: "https://example.com/energy",
    description: "<p>A short intro</p>",
    content: "<p>The whole story about power prices</p>",
    pubDate: "2026-12-01T00:00:00.000Z",
    guid: "guid-1",
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Feed",
    feedUrl: FEED_URL,
    coverImage: "",
  };
  return {
    item,
    feed: {
      title: "Feed",
      url: FEED_URL,
      folder: "News",
      items: [item],
      lastUpdated: 0,
      keywordRules: {
        overrideGlobalRules: false,
        includeLogic: "AND",
        rules: [rule("feed-1", "horoscope")],
      },
    },
    globalRules: {
      includeLogic: "AND",
      bypassAll: false,
      rules: [rule("global-1", "sponsored"), rule("global-2", "giveaway")],
    },
  };
}

/** One pass over a fresh copy of the article, as the article scope hands out. */
function pass({ item, feed, globalRules }: Setup, cache: KeywordDecisionCache) {
  return new KeywordRuleEvaluator(globalRules, cache).evaluate(
    { ...item },
    feed,
  );
}

afterEach(() => vi.restoreAllMocks());

describe("remembered keyword decisions", () => {
  it("does not read an unchanged article again, also from a new copy", () => {
    const state = setup();
    const cache = new KeywordDecisionCache();
    const parse = vi.spyOn(DOMParser.prototype, "parseFromString");
    pass(state, cache);
    expect(parse).toHaveBeenCalled();
    parse.mockClear();

    pass(state, cache);
    // A rule edit needs a new decision, but not the article's text again.
    state.globalRules.rules[0].keyword = "lottery";
    pass(state, cache);

    expect(parse).not.toHaveBeenCalled();
  });

  const hide = (state: Setup) => {
    state.globalRules.rules[0].keyword = "energy";
  };
  const show = () => {};

  it.each<[string, (s: Setup) => void, (s: Setup) => void, boolean]>([
    ["a keyword is edited in place", show, hide, false],
    [
      "a rule is added",
      show,
      (s) => s.globalRules.rules.push(rule("new", "energy")),
      false,
    ],
    ["a rule is deleted", hide, (s) => s.globalRules.rules.shift(), true],
    [
      "a rule is turned off",
      hide,
      (s) => (s.globalRules.rules[0].enabled = false),
      true,
    ],
    [
      "a rule is turned on",
      (s) => {
        hide(s);
        s.globalRules.rules[0].enabled = false;
      },
      (s) => (s.globalRules.rules[0].enabled = true),
      false,
    ],
    [
      "the match mode changes",
      (s) => (s.globalRules.rules[0].keyword = "energ"),
      (s) => (s.globalRules.rules[0].matchMode = "exact"),
      true,
    ],
    [
      "a scope is turned off",
      hide,
      (s) => (s.globalRules.rules[0].applyToTitle = false),
      true,
    ],
    [
      "the rule type changes",
      hide,
      (s) => (s.globalRules.rules[0].type = "include"),
      true,
    ],
    [
      "the include logic changes",
      (s) => {
        s.globalRules.rules = [
          rule("a", "energy", { type: "include" }),
          rule("b", "football", { type: "include" }),
        ];
      },
      (s) => (s.globalRules.includeLogic = "OR"),
      true,
    ],
    [
      "bypass is turned on",
      hide,
      (s) => (s.globalRules.bypassAll = true),
      true,
    ],
    [
      "bypass is turned off",
      (s) => {
        hide(s);
        s.globalRules.bypassAll = true;
      },
      (s) => (s.globalRules.bypassAll = false),
      false,
    ],
    [
      "the feed overrides the global rules",
      hide,
      (s) => (s.feed.keywordRules!.overrideGlobalRules = true),
      true,
    ],
    [
      "a rule of the feed is edited",
      show,
      (s) => (s.feed.keywordRules!.rules[0].keyword = "energy"),
      false,
    ],
    [
      "the feed's rules are removed",
      (s) => (s.feed.keywordRules!.rules[0].keyword = "energy"),
      (s) => (s.feed.keywordRules = undefined),
      true,
    ],
    [
      "an import or Sync replaces all rules",
      show,
      (s) =>
        (s.globalRules = { ...s.globalRules, rules: [rule("x", "energy")] }),
      false,
    ],
    [
      "a refresh changes the title",
      hide,
      (s) => (s.item.title = "Other news"),
      true,
    ],
    [
      "a refresh changes the description",
      show,
      (s) => (s.item.description = "<p>Our sponsored intro</p>"),
      false,
    ],
    [
      "the full article text is fetched",
      show,
      (s) => (s.item.content = "<p>Now with a giveaway</p>"),
      false,
    ],
    [
      "the link changes",
      (s) => (s.globalRules.rules = [rule("url", "ads", { applyToURL: true })]),
      (s) => (s.item.link = "https://example.com/ads"),
      false,
    ],
  ])("is right after %s", (_name, before, change, included) => {
    const state = setup();
    const cache = new KeywordDecisionCache();
    before(state);
    expect(pass(state, cache).included).toBe(!included);

    change(state);

    const decision = pass(state, cache);
    expect(decision.included).toBe(included);
    expect(decision).toEqual(
      KeywordFilterService.evaluateForArticle(
        state.item,
        state.feed,
        state.globalRules,
      ),
    );
  });

  it("keeps the decision when the feed moves to another folder", () => {
    const state = setup();
    const cache = new KeywordDecisionCache();
    hide(state);
    const decision = pass(state, cache);
    state.feed = { ...state.feed, folder: "Other" };
    expect(pass(state, cache)).toBe(decision);
  });

  it("keeps articles with the same guid in two feeds apart", () => {
    const state = setup();
    const cache = new KeywordDecisionCache();
    const other: Setup = {
      ...state,
      item: { ...state.item, feedUrl: "https://other.example/feed.xml" },
      feed: {
        ...state.feed,
        url: "https://other.example/feed.xml",
        keywordRules: {
          overrideGlobalRules: false,
          includeLogic: "AND",
          rules: [rule("feed-2", "energy")],
        },
      },
    };
    for (let i = 0; i < 2; i++) {
      expect(pass(state, cache).included).toBe(true);
      expect(pass(other, cache).included).toBe(false);
    }
  });

  it("drops articles that are gone", () => {
    const state = setup();
    const cache = new KeywordDecisionCache();
    for (const guid of ["guid-1", "old-1", "old-2"]) {
      pass({ ...state, item: { ...state.item, guid } }, cache);
    }
    cache.prune([state.feed]);
    expect(cache.size).toBe(1);
  });
});
