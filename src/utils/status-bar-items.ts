import { formatRefreshStatusTime, type RefreshStatus } from "./refresh-status";

export type StatusBarItemId =
  | "articles"
  | "filtered"
  | "search"
  | "refresh"
  | "failing"
  | "rules"
  | "highlights";

export interface StatusBarHighlight {
  text: string;
  color: string;
  count: number;
}

/** One fact in the dashboard status bar (#2293). */
export interface StatusBarItem {
  id: StatusBarItemId;
  icon: string;
  /** Shown beside the icon in Simple. */
  short: string;
  /** Shown in Detailed, and the icon's accessible name in Simple. */
  text: string;
  /** Muted addition in Detailed. */
  detail?: string;
  highlights?: StatusBarHighlight[];
  /** Hover text, when it says more than the text. */
  tooltip?: string;
  /** The button in Detailed. An item without one only opens Detailed. */
  action?: { label: string; name: string };
  spinning?: boolean;
}

export interface StatusBarInput {
  counts: { shown: number; filteredOut: number; total: number } | null;
  /** Names of the status and tag filters that are on. */
  activeFilters: string[];
  search: { count: number; text: string } | null;
  refresh: RefreshStatus;
  /** The person hid the failing feeds icon until the next refresh (#1353). */
  failingDismissed: boolean;
  keywordRules: {
    bypassActive: boolean;
    articlesRetrieved: number;
    globalExcluded: number;
    feedExcluded: number;
    /** Every rule that is on, global and per feed. */
    enabledRules: number;
  };
  keywordRulesTooltip: string;
  highlights: StatusBarHighlight[];
  now: number;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const YEAR = 365 * DAY;

/** Largest first: the first one that fits the elapsed time is used. */
const AGE_UNITS = [
  { size: YEAR, suffix: "y", unit: "year" },
  { size: WEEK, suffix: "w", unit: "week" },
  { size: DAY, suffix: "d", unit: "day" },
  { size: HOUR, suffix: "h", unit: "hour" },
  { size: MINUTE, suffix: "m", unit: "minute" },
];

function plural(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

/** Shortens a count so a full Simple row still fits a phone: 1234 is 1.2k. */
export function formatShortCount(count: number): string {
  if (count < 1000) return String(count);
  const [size, suffix] = count < 1_000_000 ? [1000, "k"] : [1_000_000, "M"];
  const scaled = count / size;
  // Round down, so 999,999 does not read as 1000k.
  const shown = scaled < 10 ? Math.floor(scaled * 10) / 10 : Math.floor(scaled);
  return `${shown}${suffix}`;
}

/** The time since a refresh, as "2h" for Simple and "2 hours ago" for Detailed. */
export function formatRefreshAge(
  timestamp: number,
  now: number,
): { short: string; long: string } {
  const elapsed = now - timestamp;
  const age = AGE_UNITS.find(({ size }) => elapsed >= size);
  if (!age) return { short: "now", long: "just now" };
  const amount = Math.floor(elapsed / age.size);
  return {
    short: `${amount}${age.suffix}`,
    long: `${plural(amount, age.unit)} ago`,
  };
}

function buildArticlesItem(input: StatusBarInput): StatusBarItem | null {
  const { counts } = input;
  if (!counts) return null;
  return {
    id: "articles",
    icon: "list",
    short: formatShortCount(counts.shown),
    text:
      counts.filteredOut > 0
        ? `${counts.shown} of ${plural(counts.total, "article")}`
        : plural(counts.shown, "article"),
    detail: input.activeFilters.length === 0 ? "no filters applied" : undefined,
  };
}

function buildFilteredItem(input: StatusBarInput): StatusBarItem | null {
  const filteredOut = input.counts?.filteredOut ?? 0;
  if (filteredOut === 0) return null;
  return {
    id: "filtered",
    icon: "filter",
    short: formatShortCount(filteredOut),
    text: `${filteredOut} filtered out`,
    detail: input.activeFilters.join(", ") || undefined,
    action: { label: "Change", name: "Open viewing filters" },
  };
}

function buildSearchItem(input: StatusBarInput): StatusBarItem | null {
  if (!input.search) return null;
  return {
    id: "search",
    icon: "search",
    short: formatShortCount(input.search.count),
    text: input.search.text,
  };
}

function buildRefreshItem(input: StatusBarInput): StatusBarItem | null {
  const { refresh, now } = input;
  const base = { id: "refresh", icon: "refresh-cw" } as const;
  if (refresh.refreshingCount > 0) {
    return {
      ...base,
      short: formatShortCount(refresh.refreshingCount),
      text: `Refreshing ${plural(refresh.refreshingCount, "feed")}`,
      spinning: true,
    };
  }
  // Every feed in view is left out of refreshing.
  if (refresh.completionAt === null) return null;

  const verb = refresh.scope === "all" ? "Refreshed" : "Checked";
  if (refresh.completionAt <= 0) {
    return { ...base, short: "–", text: `Not ${verb.toLowerCase()} yet` };
  }
  const age = formatRefreshAge(refresh.completionAt, now);
  return {
    ...base,
    short: age.short,
    text: `${verb} ${age.long}`,
    detail: formatRefreshStatusTime(refresh.completionAt),
  };
}

function buildFailingItem(input: StatusBarInput): StatusBarItem | null {
  const { failingCount, failingMessage } = input.refresh;
  if (failingCount === 0) return null;
  return {
    id: "failing",
    icon: "alert-circle",
    short: formatShortCount(failingCount),
    text: failingMessage ?? `${plural(failingCount, "feed")} failing`,
    action: input.failingDismissed
      ? undefined
      : {
          label: "Show",
          // Single-feed scope names the button after the message it reveals; a
          // multi-feed scope names the count it lists.
          name:
            failingMessage ??
            `Show details for ${failingCount} failing ${failingCount === 1 ? "feed" : "feeds"}`,
        },
  };
}

function buildRulesItem(input: StatusBarInput): StatusBarItem | null {
  const { bypassActive, articlesRetrieved, globalExcluded, feedExcluded } =
    input.keywordRules;
  const base = {
    id: "rules",
    tooltip: input.keywordRulesTooltip || undefined,
    action: { label: "Edit", name: "Edit keyword rules" },
  } as const;
  if (bypassActive) {
    return {
      ...base,
      icon: "eye",
      short: "off",
      text: "Keyword rules bypassed",
      detail: `showing all ${plural(articlesRetrieved, "article")}`,
    };
  }
  const hidden = globalExcluded + feedExcluded;
  if (hidden === 0) return null;
  return {
    ...base,
    icon: "eye-off",
    short: formatShortCount(hidden),
    text: `${hidden} hidden by ${plural(input.keywordRules.enabledRules, "rule")}`,
    detail: `${globalExcluded} by global rules, ${feedExcluded} by feed rules`,
  };
}

function buildHighlightsItem(input: StatusBarInput): StatusBarItem | null {
  const highlights = input.highlights.filter((entry) => entry.count > 0);
  if (highlights.length === 0) return null;
  const total = highlights.reduce((sum, entry) => sum + entry.count, 0);
  return {
    id: "highlights",
    icon: "highlighter",
    short: formatShortCount(total),
    text: `${total} highlight ${total === 1 ? "match" : "matches"}`,
    highlights,
    action: { label: "Edit", name: "Edit highlights" },
  };
}

/** The facts worth showing now, in reading order. */
export function buildStatusBarItems(input: StatusBarInput): StatusBarItem[] {
  return [
    buildArticlesItem(input),
    buildFilteredItem(input),
    buildSearchItem(input),
    buildRefreshItem(input),
    buildFailingItem(input),
    buildRulesItem(input),
    buildHighlightsItem(input),
  ].filter((item): item is StatusBarItem => item !== null);
}
