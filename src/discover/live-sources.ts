import { requestUrl } from "obsidian";
import type { FeedMetadata } from "../types/discover-types";
import type { LiveSource } from "./live-list";
import {
  parseSmallwebAtomFeed,
  type SmallwebEntry,
} from "./smallweb-atom-feed-parser";

const CHART_SIZE = 50;
const DEFAULT_COUNTRY = "us";

export const APPLE_PODCASTS = {
  name: "Apple Podcasts",
  page: "https://podcasts.apple.com/",
};
export const KAGI_SMALL_WEB = {
  name: "Kagi Small Web",
  page: "https://kagi.com/smallweb",
};
export const BEAR_BLOG = {
  name: "Bear Blog",
  page: "https://bearblog.dev/discover/",
};

function liveFeed(
  feed: Pick<FeedMetadata, "id" | "title" | "url" | "type" | "summary">,
): FeedMetadata {
  return {
    ...feed,
    imageUrl: "",
    domain: [],
    subdomain: [],
    area: [],
    topic: [],
    tags: [],
  };
}

// --- Apple Podcasts ---

interface AppleChart {
  feed?: { results?: { id?: string }[] };
}

interface AppleLookup {
  results?: {
    collectionId?: number;
    collectionName?: string;
    artistName?: string;
    primaryGenreName?: string;
    feedUrl?: string;
  }[];
}

/** The region of the system language, such as `de` for German in Germany. */
function chartCountry(): string {
  const { locale } = Intl.DateTimeFormat().resolvedOptions();
  return new Intl.Locale(locale).region?.toLowerCase() ?? DEFAULT_COUNTRY;
}

async function fetchChart(country: string): Promise<string[]> {
  const response = await requestUrl({
    url: `https://rss.marketingtools.apple.com/api/v2/${country}/podcasts/top/${CHART_SIZE}/podcasts.json`,
  });
  const { feed } = response.json as AppleChart;
  return (feed?.results ?? []).flatMap(({ id }) => id ?? []);
}

/** The chart has no feed addresses, so one more request looks them up. */
async function fetchTopPodcasts(): Promise<FeedMetadata[]> {
  const country = chartCountry();
  const ids = await fetchChart(country).catch((error: unknown) => {
    // Apple has no chart for some regions.
    if (country === DEFAULT_COUNTRY) throw error;
    return fetchChart(DEFAULT_COUNTRY);
  });
  if (ids.length === 0) return [];
  const response = await requestUrl({
    url: `https://itunes.apple.com/lookup?id=${ids.join(",")}&entity=podcast`,
  });
  const { results = [] } = response.json as AppleLookup;
  const shows = new Map(
    results.map((show) => [String(show.collectionId), show]),
  );
  return ids.flatMap((id) => {
    const show = shows.get(id);
    if (!show?.feedUrl || !show.collectionName) return [];
    return liveFeed({
      id: `apple-${id}`,
      title: show.collectionName,
      url: show.feedUrl,
      type: "Podcast",
      summary: [show.artistName, show.primaryGenreName]
        .filter(Boolean)
        .join(" · "),
    });
  });
}

export const TOP_PODCASTS: LiveSource<FeedMetadata> = {
  id: "apple-podcasts",
  fetch: fetchTopPodcasts,
};

// --- Kagi ---

const CHANNEL_LINE =
  /^https?:\/\/www\.youtube\.com\/feeds\/videos\.xml\?channel_id=([\w-]+)\s*#\s*(.+)$/;

/** Reads lines such as `<feed address> # Name https://www.youtube.com/@name`. */
export function parseChannels(text: string): FeedMetadata[] {
  const channels = new Map<string, FeedMetadata>();
  for (const line of text.split(/\r?\n/)) {
    const [, channelId, rest] = CHANNEL_LINE.exec(line.trim()) ?? [];
    const title = rest?.replace(/\s*https?:\/\/\S+$/, "").trim();
    if (!channelId || !title) continue;
    channels.set(
      channelId,
      liveFeed({
        id: `kagi-${channelId}`,
        title,
        url: `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`,
        type: "YouTube",
        summary: "A small channel from Kagi's list",
      }),
    );
  }
  return [...channels.values()];
}

export const SMALL_CHANNELS: LiveSource<FeedMetadata> = {
  id: "kagi-videos",
  fetch: async () => {
    const { text } = await requestUrl({
      url: "https://raw.githubusercontent.com/kagisearch/smallweb/main/smallyt.txt",
    });
    return parseChannels(text);
  },
};

const revivePost = (post: SmallwebEntry): SmallwebEntry => ({
  ...post,
  updatedAt: new Date(post.updatedAt),
});

export const KAGI_POSTS: LiveSource<SmallwebEntry> = {
  id: "kagi-posts",
  fetch: async () => {
    const { text } = await requestUrl({
      url: "https://kagi.com/api/v1/smallweb/feed?limit=50",
    });
    return parseSmallwebAtomFeed(text, () => {});
  },
  revive: revivePost,
};

// --- Bear Blog ---

export const BEAR_POSTS: LiveSource<SmallwebEntry> = {
  id: "bear-posts",
  fetch: async () => {
    const { text } = await requestUrl({
      url: "https://bearblog.dev/discover/feed/",
    });
    return parseSmallwebAtomFeed(text, () => {}).map((post) => ({
      ...post,
      feedUrl: `${post.blogUrl}/feed/`,
    }));
  },
  revive: revivePost,
};
