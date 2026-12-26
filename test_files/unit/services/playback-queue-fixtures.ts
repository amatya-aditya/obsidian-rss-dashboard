import type { Feed, FeedItem } from "../../../src/types/types";
import { buildArticle } from "../components/article-list-harness";

/** A podcast episode of ten minutes. */
export function queueItem(overrides: Partial<FeedItem> = {}): FeedItem {
  const guid = overrides.guid ?? "item";
  return buildArticle({
    title: `Episode ${guid}`,
    mediaType: "podcast",
    audioUrl: `https://media.example/${guid}.mp3`,
    duration: "10:00",
    ...overrides,
  });
}

export function queueFeed(
  url: string,
  items: FeedItem[],
  title = "Show",
): Feed {
  return {
    feedId: `id-${url}`,
    url,
    title,
    folder: "",
    items,
  } as unknown as Feed;
}
