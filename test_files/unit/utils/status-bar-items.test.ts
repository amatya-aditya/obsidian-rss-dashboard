import { describe, expect, it } from "vitest";
import {
  buildStatusBarItems,
  formatRefreshAge,
  formatShortCount,
  type StatusBarInput,
} from "../../../src/utils/status-bar-items";

const NOW = Date.UTC(2026, 11, 26, 12);
const HOUR = 3_600_000;

function input(overrides: Partial<StatusBarInput> = {}): StatusBarInput {
  return {
    counts: { shown: 3, filteredOut: 0, total: 3 },
    activeFilters: [],
    search: null,
    refresh: {
      scope: "all",
      isApplicable: true,
      completionAt: NOW - 2 * HOUR,
      completionLabel: "Last global refresh",
      eligibleCount: 1,
      excludedCount: 0,
      failingCount: 0,
      failingMessage: null,
      refreshingCount: 0,
      automaticOffCount: 0,
      neverCheckedCount: 0,
      nextDueAt: null,
    },
    failingDismissed: false,
    keywordRules: {
      bypassActive: false,
      articlesRetrieved: 3,
      globalExcluded: 0,
      feedExcluded: 0,
      enabledRules: 0,
    },
    keywordRulesTooltip: "",
    highlights: [],
    now: NOW,
    ...overrides,
  };
}

const ids = (value: StatusBarInput) =>
  buildStatusBarItems(value).map((item) => item.id);

describe("formatShortCount", () => {
  it.each([
    [0, "0"],
    [999, "999"],
    [1000, "1k"],
    [1234, "1.2k"],
    [12_345, "12k"],
    [999_999, "999k"],
    [1_500_000, "1.5M"],
  ])("writes %i as %s", (count, text) => {
    expect(formatShortCount(count)).toBe(text);
  });
});

describe("formatRefreshAge", () => {
  it.each([
    [30_000, "now", "just now"],
    [60_000, "1m", "1 minute ago"],
    [2 * HOUR, "2h", "2 hours ago"],
    [3 * 24 * HOUR, "3d", "3 days ago"],
    [15 * 24 * HOUR, "2w", "2 weeks ago"],
    [800 * 24 * HOUR, "2y", "2 years ago"],
    // A clock that moved back must not produce a negative age.
    [-HOUR, "now", "just now"],
  ])("writes %i ms as %s", (elapsed, short, long) => {
    expect(formatRefreshAge(NOW - elapsed, NOW)).toEqual({ short, long });
  });
});

describe("buildStatusBarItems", () => {
  it("shows only the articles and the refresh time when nothing else is going on", () => {
    expect(ids(input())).toEqual(["articles", "refresh"]);
  });

  it("orders every fact the same way", () => {
    const base = input();
    expect(
      ids(
        input({
          counts: { shown: 1, filteredOut: 2, total: 3 },
          activeFilters: ["Unread"],
          search: { count: 1, text: "Search" },
          refresh: { ...base.refresh, failingCount: 1 },
          keywordRules: { ...base.keywordRules, globalExcluded: 4 },
          highlights: [{ text: "ai", color: "#f00", count: 2 }],
        }),
      ),
    ).toEqual([
      "articles",
      "filtered",
      "search",
      "refresh",
      "failing",
      "rules",
      "highlights",
    ]);
  });

  it.each([
    [100, 20, 6, "120 hidden by 6 rules"],
    [1, 0, 1, "1 hidden by 1 rule"],
  ])(
    "adds %i and %i hidden articles and names %i enabled rules",
    (globalExcluded, feedExcluded, enabledRules, text) => {
      const { keywordRules } = input();
      const items = buildStatusBarItems(
        input({
          keywordRules: {
            ...keywordRules,
            globalExcluded,
            feedExcluded,
            enabledRules,
          },
        }),
      );
      expect(items.find(({ id }) => id === "rules")?.text).toBe(text);
    },
  );

  it("leaves out highlight words without a match", () => {
    const items = buildStatusBarItems(
      input({
        highlights: [
          { text: "ai", color: "#f00", count: 2 },
          { text: "none", color: "#0f0", count: 0 },
        ],
      }),
    );
    const item = items.find(({ id }) => id === "highlights");
    expect(item?.text).toBe("2 highlight matches");
    expect(item?.highlights?.map(({ text }) => text)).toEqual(["ai"]);
  });

  it("spins while feeds refresh, and leaves the time out when no feed can refresh", () => {
    const { refresh } = input();
    const busy = buildStatusBarItems(
      input({ refresh: { ...refresh, refreshingCount: 2 } }),
    );
    expect(busy[1]).toMatchObject({
      text: "Refreshing 2 feeds",
      short: "2",
      spinning: true,
    });
    expect(ids(input({ refresh: { ...refresh, completionAt: null } }))).toEqual(
      ["articles"],
    );
  });
});
