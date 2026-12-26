import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VideoPlayer } from "../../../src/views/video-player";
import { resolveReaderMediaRoute } from "../../../src/utils/reader-article-render";
import { shouldRenderVideoSourceBanner } from "../../../src/utils/reader-article-fetch";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import {
  Platform,
  __resetObsidianVersion,
  __setObsidianVersion,
} from "../../stubs/obsidian";
import type { FeedItem } from "../../../src/types/types";

const VOD_ID = "2904335457";
const VOD_LINK = `https://www.twitch.tv/videos/${VOD_ID}`;
const LIVE_LINK = "https://www.twitch.tv/riotgames";
// A Twitch page that is neither a VOD nor a channel, so it has no player.
const NON_PLAYABLE_LINK = "https://www.twitch.tv/directory";

type ObsidianBody = HTMLElement & {
  empty: () => void;
  createDiv: (options?: { text?: string }) => HTMLDivElement;
};

function getObsidianBody(): ObsidianBody {
  return document.body as ObsidianBody;
}

function vodItem(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    title: "Finals day 2",
    link: VOD_LINK,
    description: "",
    pubDate: "2026-03-01T12:34:56.000Z",
    guid: "vod-1",
    read: false,
    starred: false,
    tags: [],
    feedTitle: "Riot Games",
    feedUrl: "https://twitchrss.appspot.com/vod/riotgames",
    coverImage: "",
    mediaType: "video" as const,
    ...overrides,
  };
}

describe("VideoPlayer with a Twitch VOD", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    getObsidianBody().empty();
    vi.restoreAllMocks();
  });

  it("plays the VOD in Twitch's player with both Obsidian parents", () => {
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(vodItem());

    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    expect(iframe?.getAttribute("src")).toBe(
      `https://player.twitch.tv/?video=v${VOD_ID}&parent=localhost&parent=obsidian.md&autoplay=true`,
    );
    expect(iframe?.getAttribute("allow")).toContain("autoplay");
    expect(iframe?.allowFullscreen).toBe(true);
  });

  it("offers a Watch on Twitch link that works without the player", () => {
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(vodItem());

    const link = container.querySelector<HTMLAnchorElement>(".rss-video-watch");
    expect(link?.getAttribute("href")).toBe(VOD_LINK);
    expect(link?.textContent).toContain("Watch on Twitch");
    expect(link?.classList.contains("rss-video-watch--twitch")).toBe(true);
  });

  it("lists other VODs from the same channel using their cover images", () => {
    const container = getObsidianBody().createDiv();
    const player = new VideoPlayer(container);
    player.loadVideo(vodItem());

    player.setRelatedVideos([
      vodItem({
        guid: "vod-2",
        title: "Finals day 1",
        link: "https://www.twitch.tv/videos/111",
        coverImage: "https://static-cdn.jtvnw.net/cover.jpg",
      }),
    ]);

    const related = container.querySelectorAll(".rss-video-related-item");
    expect(related).toHaveLength(1);
    expect(
      container
        .querySelector(".rss-video-related-thumbnail img")
        ?.getAttribute("src"),
    ).toBe("https://static-cdn.jtvnw.net/cover.jpg");
  });

  it("does not wait for progress reports a Twitch embed cannot send", () => {
    const onProgress = vi.fn();
    const container = getObsidianBody().createDiv();
    const player = new VideoPlayer(container, undefined, onProgress, true);

    player.loadVideo(vodItem());
    player.destroy();

    expect(onProgress).not.toHaveBeenCalled();
  });

  it("still refuses an item that is neither YouTube, a Twitch VOD nor a channel", () => {
    const container = getObsidianBody().createDiv({ text: "Keep" });
    new VideoPlayer(container).loadVideo(vodItem({ link: NON_PLAYABLE_LINK }));

    expect(container.querySelector(".rss-video-player")).toBeNull();
    expect(container.textContent).toContain("Keep");
  });
});

describe("reader routing for a Twitch VOD", () => {
  it("opens a video item with a VOD link in the video player", () => {
    expect(resolveReaderMediaRoute(vodItem())).toBe("video");
  });

  it("keeps a video item with a non-playable Twitch link on the article route", () => {
    expect(resolveReaderMediaRoute(vodItem({ link: NON_PLAYABLE_LINK }))).toBe(
      "article",
    );
  });

  it("does not show the missing-source banner for a playable VOD", () => {
    expect(shouldRenderVideoSourceBanner(vodItem())).toBe(false);
  });

  it("still explains a missing player for a VOD link on an item not typed as video", () => {
    // The route only opens the player for mediaType "video", so the banner
    // must not claim a player is coming for an item that will not get one.
    const item = vodItem({ mediaType: undefined });

    expect(resolveReaderMediaRoute(item)).toBe("article");
    expect(shouldRenderVideoSourceBanner(item)).toBe(true);
  });
});

function liveItem(overrides: Partial<FeedItem> = {}): FeedItem {
  return vodItem({
    title: "riotgames is live",
    link: LIVE_LINK,
    guid: "live-1",
    ...overrides,
  });
}

describe("VideoPlayer with a Twitch live channel", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    getObsidianBody().empty();
    vi.restoreAllMocks();
  });

  it("plays the channel in Twitch's live embed, muted, with both parents", () => {
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(liveItem());

    const iframe = container.querySelector<HTMLIFrameElement>("iframe");
    expect(iframe?.getAttribute("src")).toBe(
      "https://player.twitch.tv/?channel=riotgames&parent=localhost&parent=obsidian.md&autoplay=true&muted=true",
    );
    expect(iframe?.getAttribute("allow")).toContain("autoplay");
    expect(iframe?.allowFullscreen).toBe(true);
  });

  it("lowercases the login before it reaches the iframe", () => {
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(
      liveItem({ link: "https://www.twitch.tv/RiotGames" }),
    );

    expect(container.querySelector("iframe")?.getAttribute("src")).toContain(
      "channel=riotgames&",
    );
  });

  it("offers a Watch on Twitch link to the channel that works without the player", () => {
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(liveItem());

    const link = container.querySelector<HTMLAnchorElement>(".rss-video-watch");
    expect(link?.getAttribute("href")).toBe("https://www.twitch.tv/riotgames");
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link?.textContent).toContain("Watch on Twitch");
    expect(link?.classList.contains("rss-video-watch--twitch")).toBe(true);
  });

  it("reports no progress, even with progress tracking on", () => {
    const onProgress = vi.fn();
    const container = getObsidianBody().createDiv();
    const player = new VideoPlayer(container, undefined, onProgress, true);

    player.loadVideo(
      liveItem({
        playbackProgress: { position: 120, duration: 600, lastUpdated: 0 },
      }),
    );
    player.destroy();

    expect(onProgress).not.toHaveBeenCalled();
  });

  it("lists a live item from the same channel with a LIVE label instead of a cover image", () => {
    const container = getObsidianBody().createDiv();
    const player = new VideoPlayer(container);
    player.loadVideo(vodItem());

    player.setRelatedVideos([
      liveItem({ coverImage: "https://static-cdn.jtvnw.net/live.jpg" }),
    ]);

    const thumbnail = container.querySelector(".rss-video-related-thumbnail");
    expect(thumbnail?.querySelector("img")).toBeNull();
    expect(thumbnail?.textContent).toBe("LIVE");
    expect(thumbnail?.querySelector(".rss-video-live-label")?.textContent).toBe(
      "LIVE",
    );
  });

  it("keeps a VOD's cover image in the related list beside a live item", () => {
    const container = getObsidianBody().createDiv();
    const player = new VideoPlayer(container);
    player.loadVideo(liveItem());

    player.setRelatedVideos([
      vodItem({ coverImage: "https://static-cdn.jtvnw.net/cover.jpg" }),
    ]);

    expect(
      container
        .querySelector(".rss-video-related-thumbnail img")
        ?.getAttribute("src"),
    ).toBe("https://static-cdn.jtvnw.net/cover.jpg");
    expect(container.querySelector(".rss-video-live-label")).toBeNull();
  });

  it("selects a live item from the related list through the host callback", () => {
    const onSelect = vi.fn();
    const container = getObsidianBody().createDiv();
    const player = new VideoPlayer(container, onSelect);
    player.loadVideo(vodItem());
    const live = liveItem();
    player.setRelatedVideos([live]);

    container.querySelector<HTMLElement>(".rss-video-related-item")?.click();

    expect(onSelect).toHaveBeenCalledWith(live);
  });

  it("plays YouTube when an item carries both a video id and a channel link", () => {
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(liveItem({ videoId: "abcdefghijk" }));

    expect(
      container.querySelector("iframe")?.getAttribute("src"),
    ).not.toContain("twitch.tv");
    expect(
      container.querySelector(".rss-video-watch")?.getAttribute("href"),
    ).toContain("youtube.com");
  });
});

describe("reader routing for a Twitch live channel", () => {
  it("opens a video item with a channel link in the video player", () => {
    expect(resolveReaderMediaRoute(liveItem())).toBe("video");
  });

  it("does not show the missing-source banner for a playable channel", () => {
    expect(shouldRenderVideoSourceBanner(liveItem())).toBe(false);
  });

  it("keeps an item not typed as video on the article route", () => {
    const item = liveItem({ mediaType: undefined });

    expect(resolveReaderMediaRoute(item)).toBe("article");
    // A bare channel link is not a video-looking item, so there is no banner.
    expect(shouldRenderVideoSourceBanner(item)).toBe(false);
  });

  it("still explains a missing player for a video-looking item not typed as video", () => {
    // The route only opens the player for mediaType "video", so the banner
    // must not claim a player is coming for an item that will not get one.
    const item = liveItem({
      mediaType: undefined,
      mediaContentType: "video/mp4",
    });

    expect(resolveReaderMediaRoute(item)).toBe("article");
    expect(shouldRenderVideoSourceBanner(item)).toBe(true);
  });
});

describe("VideoPlayer with Twitch on iPhone and iPad", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    getObsidianBody().empty();
    vi.restoreAllMocks();
    // The stub defaults to desktop, so set the flags of the iOS app.
    Platform.isDesktopApp = false;
    Platform.isIosApp = true;
  });

  afterEach(() => {
    Platform.isDesktopApp = true;
    Platform.isIosApp = false;
    getObsidianBody().empty();
  });

  it.each([
    ["a VOD", vodItem(), VOD_LINK],
    ["a live channel", liveItem(), LIVE_LINK],
  ])(
    "explains that %s cannot play instead of a black player",
    (_, item, watchUrl) => {
      const container = getObsidianBody().createDiv();
      new VideoPlayer(container).loadVideo(item);

      expect(container.querySelector("iframe, webview")).toBeNull();
      const message = container.querySelector(".rss-video-container");
      expect(message?.textContent).toContain(
        "can't play inside Obsidian on iPhone and iPad",
      );
      expect(message?.querySelector("a")?.getAttribute("href")).toBe(watchUrl);
      expect(
        container.querySelector(".rss-video-watch")?.getAttribute("href"),
      ).toBe(watchUrl);
    },
  );

  it("keeps a way to watch in focus mode, which drops the watch link", () => {
    const container = getObsidianBody().createDiv();
    new VideoPlayer(
      container,
      undefined,
      undefined,
      true,
      false,
      true,
    ).loadVideo(vodItem());

    expect(container.querySelector(".rss-video-watch")).toBeNull();
    const link = container.querySelector(".rss-video-container a");
    expect(link?.textContent).toBe("Watch on Twitch");
    expect(link?.getAttribute("href")).toBe(VOD_LINK);
  });

  it("still plays a YouTube video", () => {
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(vodItem({ videoId: "abcdefghijk" }));

    expect(container.querySelector("iframe")).not.toBeNull();
    expect(container.textContent).not.toContain("can't play inside Obsidian");
  });
});

describe("VideoPlayer with Twitch on Obsidian desktop 1.16", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    getObsidianBody().empty();
    vi.restoreAllMocks();
    __setObsidianVersion("1.16.2");
  });

  afterEach(() => {
    __resetObsidianVersion();
    Platform.isDesktopApp = true;
    getObsidianBody().empty();
  });

  function loadFailure(errorCode: number, isMainFrame: boolean): Event {
    return Object.assign(new Event("did-fail-load"), {
      errorCode,
      isMainFrame,
    });
  }

  it.each([
    ["a VOD", vodItem(), `video=v${VOD_ID}`],
    ["a live channel", liveItem(), "channel=riotgames"],
  ])("plays %s in a webview, which Twitch cannot block", (_, item, query) => {
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(item);

    const webview = container.querySelector("webview");
    expect(webview?.getAttribute("src")).toContain(
      `https://player.twitch.tv/?${query}&`,
    );
    expect(webview?.getAttribute("partition")).toBe(
      "persist:rss-dashboard-twitch",
    );
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("keeps the iframe on desktop versions that do not enforce framing", () => {
    __setObsidianVersion("1.15.1");
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(liveItem());

    expect(container.querySelector("webview")).toBeNull();
    expect(container.querySelector("iframe")).not.toBeNull();
  });

  it("keeps the iframe on mobile, which has no webview", () => {
    Platform.isDesktopApp = false;
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(liveItem());

    expect(container.querySelector("webview")).toBeNull();
    expect(container.querySelector("iframe")).not.toBeNull();
  });

  it("keeps YouTube in an iframe", () => {
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(liveItem({ videoId: "abcdefghijk" }));

    expect(container.querySelector("webview")).toBeNull();
    expect(container.querySelector("iframe")).not.toBeNull();
  });

  it("rebuilds the player when a move to another window destroys it", () => {
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(liveItem());
    const first = container.querySelector("webview");

    first?.dispatchEvent(new Event("destroyed"));

    const players = container.querySelectorAll("webview");
    expect(players).toHaveLength(1);
    expect(players[0]).not.toBe(first);
    expect(players[0].getAttribute("src")).toBe(first?.getAttribute("src"));
  });

  it("does not bring the player back after the Reader closes it", () => {
    const container = getObsidianBody().createDiv();
    const player = new VideoPlayer(container);
    player.loadVideo(liveItem());
    const webview = container.querySelector("webview");

    player.destroy();
    webview?.dispatchEvent(new Event("destroyed"));

    expect(container.querySelector("webview")).toBeNull();
  });

  it("says so when Twitch cannot load, beside the watch link", () => {
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(liveItem());

    container.querySelector("webview")?.dispatchEvent(loadFailure(-105, true));

    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      "Twitch player could not load",
    );
    expect(container.querySelector(".rss-video-watch--twitch")).not.toBeNull();
  });

  it.each([
    ["a VOD", vodItem(), VOD_LINK],
    ["a live channel", liveItem(), LIVE_LINK],
  ])("links the load error for %s to Twitch in focus mode", (_, item, link) => {
    const container = getObsidianBody().createDiv();
    const player = new VideoPlayer(container);
    player.setFocusMode(true);
    player.loadVideo(item);
    expect(container.querySelector(`a[href="${link}"]`)).toBeNull();

    container.querySelector("webview")?.dispatchEvent(loadFailure(-105, true));

    expect(
      container.querySelector(`[role="status"] a[href="${link}"]`)?.textContent,
    ).toBe("Watch on Twitch");
  });

  it("takes the load error back when the player is rebuilt", () => {
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(liveItem());
    const webview = container.querySelector("webview");
    webview?.dispatchEvent(loadFailure(-105, true));
    expect(container.querySelector('[role="status"]')).not.toBeNull();

    webview?.dispatchEvent(new Event("destroyed"));

    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector("webview")).not.toBeNull();
  });

  it.each([
    ["a navigation that replaced another", -3, true],
    ["a frame inside the player", -105, false],
  ])("ignores a failure from %s", (_, errorCode, isMainFrame) => {
    const container = getObsidianBody().createDiv();
    new VideoPlayer(container).loadVideo(liveItem());

    container
      .querySelector("webview")
      ?.dispatchEvent(loadFailure(errorCode, isMainFrame));

    expect(container.querySelector(".rss-video-load-error")).toBeNull();
  });
});
