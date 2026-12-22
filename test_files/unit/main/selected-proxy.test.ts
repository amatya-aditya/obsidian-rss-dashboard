import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import RssDashboardPlugin from "../../../main";
import { resolveAndLoadPreview } from "../../../src/modals/feed-manager/feed-preview-loader";
import { resolvePodcastPlatformUrl } from "../../../src/services/feed-parser";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { fetchDomainFeedIcons } from "../../../src/utils/domain-icon-helpers";
import { feedProxyFromSettings } from "../../../src/utils/proxy-utils";
import {
  ENCODED_TARGET,
  TARGET,
  feedXml,
  plainPage,
  serve,
  useAndroid,
} from "../services/feed-parser/helpers/feed-fetch-serve";

// GitHub #2112: Proxy URL names one proxy "to use only that", but feed refresh,
// preview and the Pocket Casts lookup went to the built-in public list anyway.

const PREFIX = "https://my-proxy.com/?url=";
const SELECTED = `${PREFIX}${ENCODED_TARGET}`;
const ALLORIGINS_GET = `https://api.allorigins.win/get?url=${ENCODED_TARGET}`;
const RSS2JSON = `https://api.rss2json.com/v1/api.json?rss_url=${ENCODED_TARGET}`;
const FEED = feedXml("Relayed");

/** The feed parser the plugin builds from its saved settings. */
function pluginParser(corsProxyEnabled: boolean, corsProxyUrl: string) {
  const plugin = new RssDashboardPlugin(
    new App() as unknown as ConstructorParameters<typeof RssDashboardPlugin>[0],
    {
      id: "rss-dashboard",
      name: "RSS Dashboard",
      version: "1.0.0",
      author: "Test",
      description: "Test plugin",
      minAppVersion: "1.7.2",
    },
  );
  plugin.settings = {
    ...structuredClone(DEFAULT_SETTINGS),
    corsProxyEnabled,
    corsProxyUrl,
  };
  (
    plugin as unknown as { bindSettingsBackedServices: () => void }
  ).bindSettingsBackedServices();
  return { plugin, parser: plugin.feedParser };
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("feed refresh with one selected proxy", () => {
  it("reads the feed through the selected proxy", async () => {
    const served = serve({ [SELECTED]: FEED });
    const feed = await pluginParser(true, PREFIX).parser.parseFeed(TARGET);
    expect(feed.title).toBe("Relayed");
    expect(served.requested).toEqual([TARGET, SELECTED]);
  });

  it("contacts no other proxy when the selected one fails", async () => {
    const served = serve({});
    await expect(
      pluginParser(true, PREFIX).parser.parseFeed(TARGET),
    ).rejects.toThrow("not found");
    expect(new Set(served.requested)).toEqual(new Set([TARGET, SELECTED]));
  });

  it("reads the feed through the selected proxy on Android", async () => {
    useAndroid();
    const served = serve({ [SELECTED]: FEED });
    await pluginParser(true, PREFIX).parser.parseFeed(TARGET);
    expect(served.requested).toEqual([TARGET, SELECTED]);
  });

  it("still finds the feed a page address advertises", async () => {
    const feedUrl = "https://example.com/found.xml";
    const served = serve({
      [TARGET]: plainPage(
        `<link rel="alternate" type="application/rss+xml" href="${feedUrl}">`,
      ),
      [feedUrl]: FEED,
    });
    const feed = await pluginParser(true, PREFIX).parser.parseFeed(TARGET);
    expect(feed.title).toBe("Relayed");
    const elsewhere = served.requested.filter(
      (url) => new URL(url).host !== "example.com",
    );
    expect(elsewhere).toEqual([SELECTED]);
  });

  it("asks a selected Isomorphic-Git for the plain address, as auto does", async () => {
    const isoPrefix = "https://cors.isomorphic-git.org/";
    const served = serve({ [`${isoPrefix}${TARGET}`]: FEED });
    await pluginParser(true, isoPrefix).parser.parseFeed(TARGET);
    expect(served.requested).toEqual([TARGET, `${isoPrefix}${TARGET}`]);
  });

  it("follows a proxy change without rebuilding the parser", async () => {
    const { plugin, parser } = pluginParser(true, "auto");
    plugin.settings.corsProxyUrl = PREFIX;
    const served = serve({ [SELECTED]: FEED });
    await parser.parseFeed(TARGET);
    expect(served.requested).toEqual([TARGET, SELECTED]);
  });

  it("keeps the built-in list for auto", async () => {
    const served = serve({
      [ALLORIGINS_GET]: JSON.stringify({ contents: FEED }),
    });
    await pluginParser(true, "auto").parser.parseFeed(TARGET);
    expect(served.requested).toEqual([TARGET, ALLORIGINS_GET]);
  });

  it.each([
    ["the proxy is off", false, PREFIX],
    ["no proxy is chosen", true, " "],
  ])("asks no proxy when %s", async (_label, enabled, url) => {
    const served = serve({});
    await expect(
      pluginParser(enabled, url).parser.parseFeed(TARGET),
    ).rejects.toThrow("not found");
    expect(served.requested).toEqual([TARGET]);
  });
});

describe("feed preview with one selected proxy", () => {
  it("previews the feed the selected proxy relays", async () => {
    const served = serve({ [SELECTED]: FEED });
    const preview = await resolveAndLoadPreview(TARGET, {
      corsProxyEnabled: true,
      corsProxyUrl: PREFIX,
    });
    expect(preview).toMatchObject({ title: "Relayed", finalUrl: TARGET });
    expect(served.requested).toEqual([TARGET, SELECTED]);
  });

  it("does not turn to RSS2JSON when the selected proxy fails", async () => {
    const served = serve({});
    await expect(
      resolveAndLoadPreview(TARGET, {
        corsProxyEnabled: true,
        corsProxyUrl: PREFIX,
      }),
    ).rejects.toThrow(/selected proxy/);
    expect(served.requested).toEqual([TARGET, SELECTED]);
  });

  it("keeps the RSS2JSON fallback for auto", async () => {
    const served = serve({});
    await resolveAndLoadPreview(TARGET, {
      corsProxyEnabled: true,
      corsProxyUrl: "auto",
    }).catch(() => undefined);
    expect(served.requested).toEqual([TARGET, RSS2JSON]);
  });

  it("asks no proxy when none is chosen", async () => {
    const served = serve({});
    await expect(
      resolveAndLoadPreview(TARGET, {
        corsProxyEnabled: true,
        corsProxyUrl: "",
      }),
    ).rejects.toThrow("the CORS proxy is disabled or has no URL");
    expect(served.requested).toEqual([TARGET]);
  });
});

describe("feed icon lookup with the proxy settings (#2121)", () => {
  it.each([
    ["asks only the selected proxy", true, PREFIX, [TARGET, SELECTED]],
    ["asks no proxy when the proxy is off", false, "auto", [TARGET]],
  ])("%s", async (_label, corsProxyEnabled, corsProxyUrl, expected) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const served = serve({});
    await fetchDomainFeedIcons(
      [
        {
          feed: { url: TARGET, title: "Blocked", iconUrl: "", items: [] },
          needsRefresh: true,
        },
      ],
      DEFAULT_SETTINGS.display,
      [],
      DEFAULT_SETTINGS.media,
      feedProxyFromSettings({ corsProxyEnabled, corsProxyUrl }),
    );
    expect(new Set(served.requested)).toEqual(new Set(expected));
  });
});

describe("Pocket Casts lookup with one selected proxy", () => {
  it("asks only the selected proxy for the page", async () => {
    const page = "https://pocketcasts.com/podcast/some-show/abc";
    const served = serve({});
    await expect(resolvePodcastPlatformUrl(page, PREFIX)).rejects.toThrow(
      /Failed to resolve Pocket Casts URL/,
    );
    const proxied = served.requested.filter(
      (url) => !url.startsWith("https://itunes.apple.com/"),
    );
    expect(proxied).toEqual([`${PREFIX}${encodeURIComponent(page)}`]);
  });
});
