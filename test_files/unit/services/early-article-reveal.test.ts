/**
 * @vitest-environment jsdom
 * A refresh of several feeds shows what arrived after 3 seconds, and offers
 * later articles without another redraw (#2364).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import { FeedOperationTracker } from "../../../src/services/feed-operation-tracker";
import type { FeedParser } from "../../../src/services/feed-parser";
import { FeedRefreshRunner } from "../../../src/services/feed-refresh-runner";
import type { PreviewImageCache } from "../../../src/services/preview-image-cache";
import type {
  Feed,
  FeedItem,
  RssDashboardSettings,
} from "../../../src/types/types";

function article(feedUrl: string, guid: string): FeedItem {
  return {
    title: guid,
    link: `${feedUrl}/${guid}`,
    description: "",
    pubDate: "2026-01-01T00:00:00.000Z",
    guid,
    read: false,
    starred: false,
    tags: [],
    feedTitle: feedUrl,
    feedUrl,
    coverImage: "",
  };
}

function feed(url: string, extra: Partial<Feed> = {}): Feed {
  return { title: url, url, folder: "", items: [], lastUpdated: 0, ...extra };
}

/** A runner whose feeds answer after a set number of seconds. */
function setUp(answersAfter: Record<string, number>, extra = {}) {
  const settings = {
    feeds: Object.keys(answersAfter).map((url) => feed(url, extra)),
  } as unknown as RssDashboardSettings;
  const events: string[] = [];
  const view = {
    refresh: () => events.push("refresh"),
    refreshSidebarOnly: () => {},
    offerLateArticles: (late: readonly { guid: string }[]) =>
      events.push(`offer ${late.map(({ guid }) => guid).join(" ")}`),
    refreshUnlessOffering: () => events.push("finish"),
  };
  const started: string[] = [];
  const parser = {
    refreshFeed: async (current: Feed) => {
      started.push(current.url);
      const seconds = answersAfter[current.url] ?? 0;
      await new Promise((resolve) =>
        window.setTimeout(resolve, seconds * 1000),
      );
      return { ...current, items: [article(current.url, current.url)] };
    },
  };
  const tracker = new FeedOperationTracker(new App(), {
    activeRefreshState: new Map(),
    renderStatus: async () => {},
    renderSidebar: async () => {},
    renderSidebarStatus: async () => {},
    onCancelled: () => {},
  });
  const saveSettings = vi.fn(async () => {});
  const autoQueue = vi.fn(() => 0);
  const runner = new FeedRefreshRunner({
    feedOperationTracker: tracker,
    previewImageCache: {
      warmFeed: () => {},
    } as unknown as PreviewImageCache,
    getSettings: () => settings,
    getFeedParser: () => parser as unknown as FeedParser,
    getBackgroundImportService: () => undefined,
    getAutoRefreshScheduler: () => null,
    saveSettings,
    clearFeedShardHealth: () => {},
    getActiveDashboardView: async () => view,
    autoQueue,
    announce: () => {},
    refreshFeeds: async () => {},
  });
  return {
    settings,
    events,
    started,
    tracker,
    saveSettings,
    autoQueue,
    runner,
  };
}

const seconds = (count: number) => vi.advanceTimersByTimeAsync(count * 1000);

describe("articles of a refresh that is still running (#2364)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("shows what arrived after 3 seconds and offers the rest", async () => {
    const { runner, events, saveSettings, autoQueue } = setUp({
      fast: 1,
      slow: 6,
      slower: 9,
    });
    const refresh = runner.refreshFeeds();

    await seconds(2.9);
    expect(events).toEqual([]);
    await seconds(0.2);
    expect(events).toEqual(["refresh"]);
    await seconds(4);
    expect(events).toEqual(["refresh", "offer slow"]);
    expect(saveSettings).not.toHaveBeenCalled();
    await seconds(3);
    await refresh;

    expect(events).toEqual(["refresh", "offer slow", "offer slower", "finish"]);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(autoQueue).toHaveBeenCalledTimes(1);
  });

  it("waits for the first article when none arrived in 3 seconds", async () => {
    const { runner, events } = setUp({ slow: 5.5, slower: 20 });
    const refresh = runner.refreshFeeds();

    await seconds(5);
    expect(events).toEqual([]);
    await seconds(2);
    expect(events).toEqual(["refresh"]);
    await seconds(15);
    await refresh;
  });

  it("redraws once when every feed answers within 3 seconds", async () => {
    const { runner, events } = setUp({ one: 1, two: 2 });
    const refresh = runner.refreshFeeds();
    await seconds(10);
    await refresh;

    expect(events).toEqual(["refresh"]);
  });

  it("draws nothing early after the user stops the refresh", async () => {
    const { runner, events, tracker } = setUp({ fast: 1, slow: 20 });
    const refresh = runner.refreshFeeds();
    await seconds(2);
    tracker.cancel();
    await seconds(30);
    await refresh;

    expect(events).toEqual(["refresh"]);
  });

  it("draws nothing while an import holds the feeds", async () => {
    const { runner, events, tracker } = setUp({ fast: 1, slow: 20 });
    const refresh = runner.refreshFeeds();
    await seconds(2);
    const { idle } = tracker.pause();
    await seconds(30);
    await Promise.all([refresh, idle]);

    expect(events).toEqual(["refresh"]);
  });

  it("loads feeds that failed last time after the others", async () => {
    const { runner, settings, started } = setUp({ failed: 1, b: 1, c: 1 });
    settings.feeds[0].lastFetchError = "offline";
    const refresh = runner.refreshFeeds();
    await seconds(5);
    await refresh;

    expect(started).toEqual(["b", "c", "failed"]);
    expect(settings.feeds.map(({ url }) => url)).toEqual(["failed", "b", "c"]);
  });
});
