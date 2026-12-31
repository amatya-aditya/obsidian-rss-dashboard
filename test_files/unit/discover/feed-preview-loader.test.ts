import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MediaService } from "../../../src/services/media-service";

const loadFeedForPreviewMock = vi.fn();
const resolvePodcastPlatformUrlMock = vi.fn();
const detectPodcastPlatformMock = vi.fn();

vi.mock("../../../src/services/feed-parser", () => ({
  loadFeedForPreview: loadFeedForPreviewMock,
  resolvePodcastPlatformUrl: resolvePodcastPlatformUrlMock,
}));

vi.mock("../../../src/utils/podcast-platforms", () => ({
  detectPodcastPlatform: detectPodcastPlatformMock,
}));

describe("resolveAndLoadPreview()", () => {
  beforeEach(() => {
    loadFeedForPreviewMock.mockReset();
    resolvePodcastPlatformUrlMock.mockReset();
    detectPodcastPlatformMock.mockReset();

    vi.spyOn(MediaService, "isXUrl").mockReturnValue(false);
    vi.spyOn(MediaService, "isNitterUrl").mockReturnValue(false);
    vi.spyOn(MediaService, "isMastodonUrl").mockReturnValue(false);
    vi.spyOn(MediaService, "getMastodonRssFeed").mockResolvedValue(null);
    vi.spyOn(MediaService, "isYouTubeFeed").mockReturnValue(false);
    vi.spyOn(MediaService, "getYouTubeRssFeed").mockResolvedValue(null);

    loadFeedForPreviewMock.mockResolvedValue({
      title: "Example Feed",
      latestPubDate: "2026-03-20T00:00:00.000Z",
      hasEntries: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads a plain RSS URL directly", async () => {
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    detectPodcastPlatformMock.mockReturnValue(null);

    const result = await resolveAndLoadPreview("https://example.com/feed.xml");

    expect(result.detectedType).toBe("rss");
    expect(result.finalUrl).toBe("https://example.com/feed.xml");
    expect(result.isMastodonConversion).toBe(false);
    expect(loadFeedForPreviewMock).toHaveBeenCalledWith(
      "https://example.com/feed.xml",
    );
  });

  it("adopts the discovered feed address as the resolved URL", async () => {
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    detectPodcastPlatformMock.mockReturnValue(null);
    loadFeedForPreviewMock.mockResolvedValue({
      title: "Example Feed",
      latestPubDate: "2026-03-20T00:00:00.000Z",
      hasEntries: true,
      feedUrl: "https://example.com/posts.xml",
    });

    const result = await resolveAndLoadPreview("https://example.com/blog");

    expect(result.inputUrl).toBe("https://example.com/blog");
    expect(result.finalUrl).toBe("https://example.com/posts.xml");
  });

  it("passes a manual feed encoding to preview loading", async () => {
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    detectPodcastPlatformMock.mockReturnValue(null);
    await resolveAndLoadPreview("https://example.com/feed.xml", {
      feedEncoding: "windows-1251",
    });

    expect(loadFeedForPreviewMock).toHaveBeenCalledWith(
      "https://example.com/feed.xml",
      "windows-1251",
    );
  });

  it("withholds the RSS2JSON fallback when the CORS proxy is disabled", async () => {
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    detectPodcastPlatformMock.mockReturnValue(null);
    await resolveAndLoadPreview("https://example.com/feed.xml", {
      corsProxyEnabled: false,
    });

    expect(loadFeedForPreviewMock).toHaveBeenCalledWith(
      "https://example.com/feed.xml",
      undefined,
      { allowRss2JsonFallback: false },
    );
  });

  it("throws a decommission error for X/Twitter URLs", async () => {
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    vi.spyOn(MediaService, "isXUrl").mockReturnValue(true);

    await expect(resolveAndLoadPreview("https://x.com/user")).rejects.toThrow(
      "X/Twitter and Nitter RSS feeds are no longer supported.",
    );
    expect(loadFeedForPreviewMock).not.toHaveBeenCalled();
  });

  it("throws a decommission error for Nitter URLs", async () => {
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    vi.spyOn(MediaService, "isNitterUrl").mockReturnValue(true);

    await expect(
      resolveAndLoadPreview("https://nitter.net/user/rss"),
    ).rejects.toThrow(
      "X/Twitter and Nitter RSS feeds are no longer supported.",
    );
    expect(loadFeedForPreviewMock).not.toHaveBeenCalled();
  });

  it("resolves YouTube page URLs to RSS feed URLs before loading", async () => {
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    vi.spyOn(MediaService, "isYouTubeFeed").mockReturnValue(true);
    vi.spyOn(MediaService, "getYouTubeRssFeed").mockResolvedValue(
      "https://www.youtube.com/feeds/videos.xml?channel_id=UC123",
    );

    const result = await resolveAndLoadPreview("https://youtube.com/@handle");

    expect(result.detectedType).toBe("youtube");
    expect(result.isMastodonConversion).toBe(false);
    expect(result.finalUrl).toBe(
      "https://www.youtube.com/feeds/videos.xml?channel_id=UC123",
    );
    expect(loadFeedForPreviewMock).toHaveBeenCalledWith(
      "https://www.youtube.com/feeds/videos.xml?channel_id=UC123",
    );
  });

  it("resolves Mastodon profile URLs to RSS feed URLs before loading", async () => {
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    vi.spyOn(MediaService, "isMastodonUrl").mockReturnValue(true);
    vi.spyOn(MediaService, "getMastodonRssFeed").mockResolvedValue(
      "https://mastodon.social/@user.rss",
    );

    const result = await resolveAndLoadPreview("https://mastodon.social/@user");

    expect(result.detectedType).toBe("rss");
    expect(result.isMastodonConversion).toBe(true);
    expect(result.finalUrl).toBe("https://mastodon.social/@user.rss");
    expect(loadFeedForPreviewMock).toHaveBeenCalledWith(
      "https://mastodon.social/@user.rss",
    );
  });

  it("resolves podcast platform URLs before loading", async () => {
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    detectPodcastPlatformMock.mockReturnValue({
      id: "apple",
      name: "Apple Podcasts",
    });
    resolvePodcastPlatformUrlMock.mockResolvedValue(
      "https://example.com/podcast.rss",
    );

    const result = await resolveAndLoadPreview(
      "https://podcasts.apple.com/show/123",
      { corsProxyEnabled: true, corsProxyUrl: "https://proxy.example.com/" },
    );

    expect(result.detectedType).toBe("podcast");
    expect(result.isMastodonConversion).toBe(false);
    expect(result.finalUrl).toBe("https://example.com/podcast.rss");
    expect(resolvePodcastPlatformUrlMock).toHaveBeenCalledWith(
      "https://podcasts.apple.com/show/123",
      "https://proxy.example.com/",
      { allowProxyFallback: true },
    );
  });

  it("resolves Pocket Casts with the CORS proxy off, forbidding the proxy fallback", async () => {
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    detectPodcastPlatformMock.mockReturnValue({
      id: "pocketcasts",
      name: "Pocket Casts",
    });
    resolvePodcastPlatformUrlMock.mockResolvedValue(
      "https://example.com/podcast.rss",
    );

    const result = await resolveAndLoadPreview(
      "https://pocketcasts.com/podcast/show/abc",
      { corsProxyEnabled: false },
    );

    expect(result.finalUrl).toBe("https://example.com/podcast.rss");
    expect(resolvePodcastPlatformUrlMock).toHaveBeenCalledWith(
      "https://pocketcasts.com/podcast/show/abc",
      undefined,
      { allowProxyFallback: false },
    );
  });
});

describe("describeNewestItem()", () => {
  it("says today when latest pubdate is within same day offset", async () => {
    const { describeNewestItem } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");
    const now = new Date("2026-03-22T12:00:00.000Z").getTime();
    const latest = "2026-03-22T00:30:00.000Z";
    expect(describeNewestItem(latest, "article", now)).toBe(
      "newest article today",
    );
  });

  it("counts the days for older dates", async () => {
    const { describeNewestItem } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");
    const now = new Date("2026-03-22T12:00:00.000Z").getTime();
    const latest = "2026-03-20T00:30:00.000Z";
    expect(describeNewestItem(latest, "article", now)).toBe(
      "newest article 2 days ago",
    );
  });
});

describe("Mastodon folder defaults", () => {
  it("routes Mastodon conversions to the configured Mastodon folder", async () => {
    const { getDefaultFolderForResolvedFeed } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    const folder = getDefaultFolderForResolvedFeed(
      {
        detectedType: "rss",
        inputUrl: "https://mastodon.social/@user.rss",
        finalUrl: "https://mastodon.social/@user.rss",
        isMastodonConversion: true,
      },
      {
        defaultMastodonFolder: "Social/Mastodon",
        defaultRssFolder: "RSS",
      },
    );

    expect(folder).toBe("Social/Mastodon");
  });

  it("treats configured and legacy Mastodon folders as auto-assignable", async () => {
    const { shouldAutoAssignFolder } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    expect(
      shouldAutoAssignFolder("Social/Mastodon", {
        defaultMastodonFolder: "Social/Mastodon",
      }),
    ).toBe(true);
    expect(shouldAutoAssignFolder("Mastodon", {})).toBe(true);
  });

  it("routes a direct Mastodon .rss feed URL to the Mastodon folder", async () => {
    const { getDefaultFolderForResolvedFeed } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    const folder = getDefaultFolderForResolvedFeed(
      {
        detectedType: "rss",
        inputUrl: "https://mastodon.social/@zackwhittaker.rss",
        finalUrl: "https://mastodon.social/@zackwhittaker.rss",
        isMastodonConversion: false,
      },
      {
        defaultMastodonFolder: "Social/Mastodon",
        defaultRssFolder: "RSS",
      },
    );

    expect(folder).toBe("Social/Mastodon");
  });
});

describe("YouTube handle URL is not misidentified as Mastodon (#548)", () => {
  beforeEach(() => {
    loadFeedForPreviewMock.mockReset();
    resolvePodcastPlatformUrlMock.mockReset();
    detectPodcastPlatformMock.mockReset();

    // Do NOT mock isMastodonUrl or isYouTubeFeed — we want real detection
    // to ensure precedence is correct.
    vi.spyOn(MediaService, "isXUrl").mockReturnValue(false);
    vi.spyOn(MediaService, "isNitterUrl").mockReturnValue(false);
    vi.spyOn(MediaService, "getYouTubeRssFeed").mockResolvedValue(
      "https://www.youtube.com/feeds/videos.xml?channel_id=UCsBjURrPoezykLs9EqgamOA",
    );
    vi.spyOn(MediaService, "getMastodonRssFeed").mockResolvedValue(
      "https://mastodon.social/@user.rss",
    );

    detectPodcastPlatformMock.mockReturnValue(null);

    loadFeedForPreviewMock.mockResolvedValue({
      title: "Test Feed",
      latestPubDate: "2026-09-29T00:00:00.000Z",
      hasEntries: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("detects a YouTube /@handle URL as youtube, not Mastodon", async () => {
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    const result = await resolveAndLoadPreview(
      "https://www.youtube.com/@Fireship",
    );

    expect(result.detectedType).toBe("youtube");
    expect(result.isMastodonConversion).toBe(false);
    expect(result.finalUrl).toBe(
      "https://www.youtube.com/feeds/videos.xml?channel_id=UCsBjURrPoezykLs9EqgamOA",
    );
    expect(MediaService.getYouTubeRssFeed).toHaveBeenCalled();
    expect(MediaService.getMastodonRssFeed).not.toHaveBeenCalled();
  });

  it("still detects a genuine Mastodon /@user URL as Mastodon", async () => {
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    const result = await resolveAndLoadPreview(
      "https://mastodon.social/@Gargron",
    );

    expect(result.detectedType).toBe("rss");
    expect(result.isMastodonConversion).toBe(true);
    expect(result.finalUrl).toBe("https://mastodon.social/@user.rss");
    expect(MediaService.getMastodonRssFeed).toHaveBeenCalled();
  });

  it("assigns the Videos folder, not Mastodon, for a YouTube handle preview", async () => {
    const { getDefaultFolderForResolvedFeed } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    const folder = getDefaultFolderForResolvedFeed(
      {
        detectedType: "youtube",
        inputUrl: "https://www.youtube.com/@Fireship",
        finalUrl:
          "https://www.youtube.com/feeds/videos.xml?channel_id=UCsBjURrPoezykLs9EqgamOA",
        isMastodonConversion: false,
      },
      {
        defaultYouTubeFolder: "Videos",
        defaultMastodonFolder: "Mastodon",
      },
    );

    expect(folder).toBe("Videos");
  });

  it("shows no Mastodon conversion notice for a YouTube handle preview", async () => {
    const { getPreviewConversionNotice } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    const notice = getPreviewConversionNotice({
      isMastodonConversion: false,
    });

    expect(notice).toBe("");
  });

  it("suggests the Videos folder for a resolved YouTube handle preview", async () => {
    const { resolveAndLoadPreview, getDefaultFolderForResolvedFeed } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    const preview = await resolveAndLoadPreview(
      "https://www.youtube.com/@Fireship",
    );

    expect(
      getDefaultFolderForResolvedFeed(preview, {
        defaultYouTubeFolder: "Videos",
        defaultMastodonFolder: "Mastodon",
      }),
    ).toBe("Videos");
  });

  it("shows no Mastodon notice for a resolved YouTube handle preview", async () => {
    const { resolveAndLoadPreview, getPreviewConversionNotice } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    const preview = await resolveAndLoadPreview(
      "https://www.youtube.com/@Fireship",
    );

    expect(getPreviewConversionNotice(preview)).toBe("");
  });

  it("shows the Mastodon notice and folder for a genuine Mastodon profile", async () => {
    const {
      resolveAndLoadPreview,
      getPreviewConversionNotice,
      getDefaultFolderForResolvedFeed,
    } = await import("../../../src/modals/feed-manager/feed-preview-loader");

    const preview = await resolveAndLoadPreview(
      "https://mastodon.social/@Gargron",
    );

    expect(getPreviewConversionNotice(preview)).toBe(
      " (Mastodon > RSS auto-discovery)",
    );
    expect(
      getDefaultFolderForResolvedFeed(preview, {
        defaultYouTubeFolder: "Videos",
        defaultMastodonFolder: "Mastodon",
      }),
    ).toBe("Mastodon");
  });

  it("keeps a YouTube RSS feed URL as youtube without Mastodon or channel lookups", async () => {
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");
    const feedUrl =
      "https://www.youtube.com/feeds/videos.xml?channel_id=UCsBjURrPoezykLs9EqgamOA";

    const result = await resolveAndLoadPreview(feedUrl);

    expect(result.detectedType).toBe("youtube");
    expect(result.isMastodonConversion).toBe(false);
    expect(result.finalUrl).toBe(feedUrl);
    expect(MediaService.getYouTubeRssFeed).not.toHaveBeenCalled();
    expect(MediaService.getMastodonRssFeed).not.toHaveBeenCalled();
  });

  it("detects a YouTube /channel/ URL as youtube, not Mastodon", async () => {
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    const result = await resolveAndLoadPreview(
      "https://www.youtube.com/channel/UCsBjURrPoezykLs9EqgamOA",
    );

    expect(result.detectedType).toBe("youtube");
    expect(result.isMastodonConversion).toBe(false);
    expect(MediaService.getYouTubeRssFeed).toHaveBeenCalled();
    expect(MediaService.getMastodonRssFeed).not.toHaveBeenCalled();
  });

  it("reports an unresolvable YouTube handle instead of falling back to Mastodon", async () => {
    vi.spyOn(MediaService, "getYouTubeRssFeed").mockResolvedValue(null);
    const { resolveAndLoadPreview } =
      await import("../../../src/modals/feed-manager/feed-preview-loader");

    await expect(
      resolveAndLoadPreview("https://www.youtube.com/@Fireship"),
    ).rejects.toThrow("Could not resolve YouTube channel");
    expect(MediaService.getMastodonRssFeed).not.toHaveBeenCalled();
  });
});
