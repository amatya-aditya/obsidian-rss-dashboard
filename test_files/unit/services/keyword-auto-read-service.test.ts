import { describe, expect, it } from "vitest";
import { KeywordAutoReadService } from "../../../src/services/keyword-auto-read-service";
import type {
  Feed,
  FeedItem,
  KeywordFilterRule,
  RssDashboardSettings,
} from "../../../src/types/types";

function createRule(
  overrides: Partial<KeywordFilterRule> = {},
): KeywordFilterRule {
  return {
    id: "rule-1",
    type: "exclude",
    keyword: "alpha",
    matchMode: "partial",
    applyToTitle: true,
    applyToSummary: false,
    applyToContent: false,
    enabled: true,
    createdAt: 1,
    autoReadOnMatch: true,
    ...overrides,
  };
}

function createItem(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    title: "alpha article",
    link: "https://example.com/a",
    description: "",
    pubDate: "2026-01-01T00:00:00Z",
    guid: "article-1",
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Example",
    feedUrl: "https://example.com/feed.xml",
    coverImage: "",
    ...overrides,
  };
}

function createFeed(overrides: Partial<Feed> = {}): Feed {
  return {
    title: "Example",
    url: "https://example.com/feed.xml",
    folder: "",
    feedId: "feed-1",
    items: [createItem()],
    lastUpdated: 1,
    ...overrides,
  };
}

function createSettings(
  overrides: Partial<RssDashboardSettings> = {},
): RssDashboardSettings {
  return {
    keywordRules: {
      includeLogic: "AND",
      bypassAll: false,
      rules: [createRule()],
    },
    feeds: [createFeed()],
    ...overrides,
  } as RssDashboardSettings;
}

describe("KeywordAutoReadService", () => {
  it("marks a global exclusion once and preserves the marker for a manual unread", () => {
    const settings = createSettings();
    const [first] = KeywordAutoReadService.planUpdates(settings);
    expect(first?.changes).toEqual({
      read: true,
      autoReadRuleIds: ["global:rule-1"],
    });

    const item = settings.feeds[0]?.items[0];
    if (!item) throw new Error("Expected item");
    item.autoReadRuleIds = ["global:rule-1"];
    item.read = false;
    expect(KeywordAutoReadService.planUpdates(settings)).toEqual([]);
  });

  it("records older matches as processed without marking them read in future-only mode", () => {
    const settings = createSettings({
      keywordRules: {
        includeLogic: "AND",
        bypassAll: false,
        rules: [createRule({ autoReadAfterMs: 200 })],
      },
      feeds: [createFeed({ items: [createItem({ firstSeenMs: 100 })] })],
    });

    expect(KeywordAutoReadService.planUpdates(settings)[0]?.changes).toEqual({
      read: false,
      autoReadRuleIds: ["global:rule-1"],
    });
  });

  it("counts current unread matches only when the chosen global or feed rule hides them", () => {
    const globalRule = createRule({ autoReadOnMatch: false });
    const settings = createSettings({
      keywordRules: {
        includeLogic: "AND",
        bypassAll: false,
        rules: [globalRule],
      },
    });
    expect(
      KeywordAutoReadService.countCurrentUnreadMatches(settings, globalRule),
    ).toBe(1);

    const feedRule = createRule({ id: "feed-rule", autoReadOnMatch: false });
    const feed = createFeed();
    const feedRules = {
      includeLogic: "AND" as const,
      overrideGlobalRules: true,
      rules: [feedRule],
    };
    expect(
      KeywordAutoReadService.countCurrentUnreadMatches(
        settings,
        feedRule,
        feed,
        feedRules,
      ),
    ).toBe(1);
  });

  it("uses the feed rule scope when a feed overrides global filtering", () => {
    const feedRule = createRule({ id: "same-rule-id" });
    const settings = createSettings({
      keywordRules: {
        includeLogic: "AND",
        bypassAll: false,
        rules: [createRule({ id: "same-rule-id" })],
      },
      feeds: [
        createFeed({
          keywordRules: {
            includeLogic: "AND",
            overrideGlobalRules: true,
            rules: [],
          },
        }),
      ],
    });
    expect(KeywordAutoReadService.planUpdates(settings)).toEqual([]);

    const feed = settings.feeds[0];
    if (!feed?.keywordRules) throw new Error("Expected feed rules");
    feed.keywordRules.rules = [feedRule];
    expect(KeywordAutoReadService.planUpdates(settings)[0]?.changes).toEqual({
      read: true,
      autoReadRuleIds: ["feed:feed-1:same-rule-id"],
    });
  });

  // Matching article text is slow on large feed lists and freezes Obsidian at
  // startup, so rules that cannot mark anything read must not trigger it (#2105).
  function createItemThatRecordsReads(): {
    item: FeedItem;
    titleReads: () => number;
  } {
    const item = createItem();
    let reads = 0;
    Object.defineProperty(item, "title", {
      get: () => {
        reads += 1;
        return "alpha article";
      },
    });
    return { item, titleReads: () => reads };
  }

  it.each([
    ["does not mark items read", { autoReadOnMatch: undefined }],
    ["is disabled", { enabled: false }],
    ["is an include rule", { type: "include" as const }],
  ])("leaves article text alone when the only rule %s", (_name, overrides) => {
    const { item, titleReads } = createItemThatRecordsReads();
    const rules = [createRule(overrides)];
    const settings = createSettings({
      keywordRules: { includeLogic: "AND", bypassAll: false, rules },
      feeds: [
        createFeed({
          items: [item],
          keywordRules: {
            includeLogic: "AND",
            overrideGlobalRules: false,
            rules,
          },
        }),
      ],
    });

    expect(KeywordAutoReadService.planUpdates(settings)).toEqual([]);
    expect(titleReads()).toBe(0);
  });

  it("checks only the feed whose own rule marks items read", () => {
    const { item, titleReads } = createItemThatRecordsReads();
    const settings = createSettings({
      keywordRules: {
        includeLogic: "AND",
        bypassAll: false,
        rules: [createRule({ keyword: "beta", autoReadOnMatch: false })],
      },
      feeds: [
        createFeed({ url: "https://example.com/other.xml", items: [item] }),
        createFeed({
          keywordRules: {
            includeLogic: "AND",
            overrideGlobalRules: false,
            rules: [createRule({ id: "feed-rule" })],
          },
        }),
      ],
    });

    expect(KeywordAutoReadService.planUpdates(settings)).toEqual([
      {
        feedUrl: "https://example.com/feed.xml",
        guid: "article-1",
        changes: { read: true, autoReadRuleIds: ["feed:feed-1:feed-rule"] },
      },
    ]);
    expect(titleReads()).toBe(0);
  });
});
