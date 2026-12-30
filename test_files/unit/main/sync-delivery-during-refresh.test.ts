/**
 * @vitest-environment jsdom
 * Sync delivers another device's changes while a slow feed is still loading.
 * The delivery replaces the loaded feeds, so the slow result must not be built
 * from the feed as it was when its fetch began (#2363).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import {
  type Device,
  feed,
  SETTLE_MS,
  sharedFiles,
  startDevice,
  syncFiles,
  syncUntilQuiet,
} from "./two-device-sync";

const OLD_GUID = "https://feed-x.test/old";

function feedXml(id: string, articles: string[]): string {
  const items = articles
    .map((name) => {
      const url = `https://${id}.test/${name}`;
      return `<item><guid>${url}</guid><title>${name}</title><link>${url}</link><pubDate>Thu, 01 Jan 2026 00:00:00 GMT</pubDate></item>`;
    })
    .join("");
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>${id}</title><link>https://${id}.test</link><description>d</description>${items}</channel></rss>`;
}

describe("a Sync delivery while a slow feed loads", () => {
  let a: Device;
  let b: Device;
  let answerSlowFeed: () => void;
  let failSlowFeed: (error: Error) => void;

  beforeEach(async () => {
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    a = await startDevice();
    b = await startDevice(sharedFiles(a.files));
    // Close to the articles' dates, so retention keeps them.
    vi.useFakeTimers({ now: new Date("2026-01-02T00:00:00.000Z") });

    let articles = ["old"];
    let slow = Promise.resolve();
    vi.spyOn(obsidian, "requestUrl").mockImplementation(((
      request: string | { url: string },
    ) => {
      const url = typeof request === "string" ? request : request.url;
      const id = url.includes("feed-x") ? "feed-x" : "feed-y";
      const text = feedXml(id, articles);
      const response = {
        status: 200,
        headers: { "content-type": "application/rss+xml" },
        text,
        arrayBuffer: new TextEncoder().encode(text).buffer,
        json: null,
      };
      return id === "feed-x"
        ? slow.then(() => response)
        : Promise.resolve(response);
    }) as unknown as typeof obsidian.requestUrl);

    // Both devices hold the old article as the feed itself names it.
    await a.plugin.refreshFeeds();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    await syncUntilQuiet(a, b);
    articles = ["old", "new"];
    slow = new Promise<void>((resolve, reject) => {
      answerSlowFeed = resolve;
      failSlowFeed = reject;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function slowFeed({ plugin }: Device): (typeof plugin.settings.feeds)[0] {
    const found = plugin.settings.feeds.find((entry) =>
      entry.url.includes("feed-x"),
    );
    if (!found) throw new Error("feed-x is missing");
    return found;
  }

  function oldArticle(device: Device): { read?: boolean; starred?: boolean } {
    const item = slowFeed(device).items.find(({ guid }) => guid === OLD_GUID);
    if (!item) throw new Error("The stored article is missing");
    return { read: item.read, starred: item.starred };
  }

  function hasNewArticle(device: Device): boolean {
    return slowFeed(device).items.some(
      ({ guid }) => guid === "https://feed-x.test/new",
    );
  }

  /** B refreshes; `meanwhile` runs before the slow feed answers. */
  async function refreshWith(
    meanwhile: () => Promise<void>,
    answer = () => answerSlowFeed(),
  ): Promise<void> {
    const refresh = b.plugin.refreshFeeds();
    await vi.advanceTimersByTimeAsync(100);
    await meanwhile();
    answer();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    await refresh;
  }

  it("keeps the read and starred marks that arrived", async () => {
    await refreshWith(async () => {
      await a.plugin.updateArticle(OLD_GUID, feed("feed-x").url, {
        read: true,
        starred: true,
      });
      await vi.advanceTimersByTimeAsync(SETTLE_MS);
      await syncFiles(a, b);
      expect(oldArticle(b)).toEqual({ read: true, starred: true });
    });

    expect(hasNewArticle(b)).toBe(true);
    expect(oldArticle(b)).toEqual({ read: true, starred: true });
    await syncUntilQuiet(a, b);
    expect(oldArticle(a)).toEqual({ read: true, starred: true });
    expect(oldArticle(b)).toEqual({ read: true, starred: true });
  });

  it("keeps a mark made on this device after the delivery", async () => {
    await refreshWith(async () => {
      await a.plugin.updateArticle(
        "https://feed-y.test/old",
        feed("feed-y").url,
        {
          read: true,
        },
      );
      await vi.advanceTimersByTimeAsync(SETTLE_MS);
      await syncFiles(a, b);
      await b.plugin.updateArticle(OLD_GUID, feed("feed-x").url, {
        starred: true,
      });
    });

    expect(oldArticle(b).starred).toBe(true);
    await syncUntilQuiet(a, b);
    expect(oldArticle(a).starred).toBe(true);
    expect(oldArticle(b).starred).toBe(true);
  });

  async function deliverStar(): Promise<void> {
    await a.plugin.updateArticle(OLD_GUID, feed("feed-x").url, {
      starred: true,
    });
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    await syncFiles(a, b);
  }

  it("keeps the marks that arrived when the slow feed fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await refreshWith(deliverStar, () => failSlowFeed(new Error("offline")));

    expect(slowFeed(b).lastFetchError).toBeTruthy();
    expect(oldArticle(b).starred).toBe(true);
  });

  it("keeps the marks that arrived when the slow feed times out", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    b.plugin.settings.feedRefreshTimeoutSeconds = 30;
    const refresh = b.plugin.refreshFeeds();
    await vi.advanceTimersByTimeAsync(100);
    await deliverStar();
    await vi.advanceTimersByTimeAsync(31_000);
    await refresh;

    expect(slowFeed(b).lastFetchError).toMatch(/^Timed out/);
    expect(oldArticle(b).starred).toBe(true);
    // An answer after the time limit changes nothing.
    answerSlowFeed();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(hasNewArticle(b)).toBe(false);
  });

  it("waits for a delivery that is still loading", async () => {
    let finishRead: () => void = () => undefined;
    await refreshWith(
      async () => {
        await a.plugin.updateArticle(OLD_GUID, feed("feed-x").url, {
          starred: true,
        });
        await vi.advanceTimersByTimeAsync(SETTLE_MS);
        const { adapter } = b.app.vault;
        const read = adapter.read.bind(adapter);
        const held = new Promise<void>((resolve) => {
          finishRead = resolve;
        });
        vi.spyOn(adapter, "read").mockImplementation(async (path) => {
          await held;
          return read(path);
        });
        await syncFiles(a, b);
      },
      () => {
        answerSlowFeed();
        window.setTimeout(finishRead, 1000);
      },
    );
    await syncUntilQuiet(a, b);

    expect(hasNewArticle(b)).toBe(true);
    expect(oldArticle(a).starred).toBe(true);
    expect(oldArticle(b).starred).toBe(true);
  });

  it("does not bring back a feed that the delivery removed", async () => {
    await refreshWith(async () => {
      const { feeds } = a.plugin.settings;
      feeds.splice(feeds.indexOf(slowFeed(a)), 1);
      await a.plugin.saveSettings();
      await vi.advanceTimersByTimeAsync(SETTLE_MS);
      await syncFiles(a, b);
      expect(b.plugin.settings.feeds).toHaveLength(1);
    });
    await syncUntilQuiet(a, b);

    expect(a.plugin.settings.feeds).toHaveLength(1);
    expect(b.plugin.settings.feeds).toHaveLength(1);
  });

  it("keeps marks on a new article when Obsidian closes before the refresh ends", async () => {
    const newArticle = ({ plugin }: Device) =>
      plugin.settings.feeds
        .find(({ url }) => url.includes("feed-y"))
        ?.items.find(({ guid }) => guid === "https://feed-y.test/new");
    void b.plugin.refreshFeeds();
    await vi.advanceTimersByTimeAsync(4000);
    expect(newArticle(b)).toBeDefined();
    await b.plugin.updateArticle(
      "https://feed-y.test/new",
      feed("feed-y").url,
      { read: true, starred: true },
    );
    await vi.advanceTimersByTimeAsync(2000);

    const reopened = await startDevice(undefined, b);
    const refresh = reopened.plugin.refreshFeeds();
    answerSlowFeed();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    await refresh;

    expect(newArticle(reopened)).toMatchObject({ read: true, starred: true });
  });

  it("keeps an article that was marked as read during the refresh after a restart and the next refresh", async () => {
    const newGuid = "https://feed-y.test/new";
    const newArticles = ({ plugin }: Device) =>
      plugin.settings.feeds.flatMap(({ items }) =>
        items.filter(({ guid }) => guid === newGuid),
      );
    // The list marks an article and queues the change (#2389).
    await refreshWith(async () => {
      await vi.advanceTimersByTimeAsync(4000);
      const [article] = newArticles(b);
      if (!article) throw new Error("The new article has not arrived");
      article.read = true;
      await b.plugin.queueArticleStateSave([
        {
          feedUrl: feed("feed-y").url,
          guid: newGuid,
          changes: { read: true },
        },
      ]);
    });
    expect(newArticles(b)).toMatchObject([{ read: true }]);

    const reopened = await startDevice(undefined, b);
    expect(newArticles(reopened)).toMatchObject([{ read: true }]);

    await reopened.plugin.refreshFeeds();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(newArticles(reopened)).toMatchObject([{ read: true }]);
  });

  it("keeps a feed name and folder that arrived", async () => {
    await refreshWith(async () => {
      Object.assign(slowFeed(a), { title: "Renamed", folder: "News" });
      await a.plugin.saveSettings();
      await vi.advanceTimersByTimeAsync(SETTLE_MS);
      await syncFiles(a, b);
      expect(slowFeed(b).title).toBe("Renamed");
    });

    expect(slowFeed(b)).toMatchObject({ title: "Renamed", folder: "News" });
    await syncUntilQuiet(a, b);
    expect(slowFeed(a)).toMatchObject({ title: "Renamed", folder: "News" });
  });
});
