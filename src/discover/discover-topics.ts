import type { FeedMetadata, FeedType } from "../types/discover-types";

export type TopicColor =
  "blue" | "green" | "yellow" | "red" | "orange" | "pink" | "cyan" | "purple";

/** What the list shows: every feed, one kind of feed, posts, or one topic. */
export interface DiscoverTopic {
  id: string;
  icon: string;
  /** Absent for all topics, which use the accent color. */
  color?: TopicColor;
}

export const ALL_TOPICS: DiscoverTopic = { id: "All", icon: "rss" };
export const PODCASTS_TOPIC: DiscoverTopic = {
  id: "Podcasts",
  icon: "mic",
  color: "purple",
};
export const VIDEOS_TOPIC: DiscoverTopic = {
  id: "Videos",
  icon: "play",
  color: "red",
};
export const SMALL_WEB_TOPIC: DiscoverTopic = {
  id: "Small Web",
  icon: "sparkles",
  color: "cyan",
};

const TOPIC_LOOKS: Record<string, [icon: string, color: TopicColor]> = {
  Technology: ["cpu", "blue"],
  Science: ["flask-conical", "green"],
  Philosophy: ["lightbulb", "yellow"],
  News: ["newspaper", "red"],
  History: ["landmark", "orange"],
  Arts: ["palette", "pink"],
  Business: ["briefcase", "cyan"],
  Culture: ["globe", "purple"],
  Society: ["users", "blue"],
  Engineering: ["wrench", "green"],
  Economics: ["trending-up", "yellow"],
  "Self-Improvement": ["sprout", "red"],
  Education: ["graduation-cap", "orange"],
  Humor: ["smile", "pink"],
  Politics: ["flag", "cyan"],
  Psychology: ["heart", "purple"],
  Mathematics: ["sigma", "blue"],
  Environment: ["leaf", "green"],
  Anthropology: ["person-standing", "yellow"],
  Data: ["database", "red"],
  Sustainability: ["recycle", "orange"],
  Design: ["pencil", "pink"],
  Health: ["activity", "cyan"],
};

const VIDEO_TYPES: ReadonlySet<FeedType> = new Set<FeedType>([
  "YouTube",
  "Video Series",
  "Vlog",
]);

export function discoverMediaType(
  type: FeedType,
): "article" | "video" | "podcast" {
  if (type === "Podcast") return "podcast";
  return VIDEO_TYPES.has(type) ? "video" : "article";
}

export function isInTopic(feed: FeedMetadata, topicId: string): boolean {
  switch (topicId) {
    case ALL_TOPICS.id:
      return true;
    case PODCASTS_TOPIC.id:
      return discoverMediaType(feed.type) === "podcast";
    case VIDEOS_TOPIC.id:
      return discoverMediaType(feed.type) === "video";
    default:
      return feed.domain.includes(topicId);
  }
}

/** The catalog's own topics, the largest first. */
export function catalogTopics(
  feeds: readonly FeedMetadata[],
): (DiscoverTopic & { count: number })[] {
  const counts = new Map<string, number>();
  for (const id of feeds.flatMap((feed) => [...new Set(feed.domain)])) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return Array.from(counts, ([id, count]) => {
    const [icon, color] = TOPIC_LOOKS[id] ?? ["hash", "blue" as const];
    return { id, icon, color, count };
  }).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
}

/** The sidebar scope that shows Discover in place of the articles (#2322). */
export const DISCOVER_SCOPE = ":discover";
