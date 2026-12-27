import type { QueuedMedia } from "./playback-queue-service";
import { formatLength, mediaLengthSeconds } from "../utils/media-length";
import { webLink } from "../utils/web-link";

/** The queue as a numbered list, for a note. */
export function queueToMarkdown(entries: readonly QueuedMedia[]): string {
  return entries
    .map(({ item, feed, kind }, index) => {
      const length = mediaLengthSeconds(item);
      const parts = [
        webLink(item.title, item.link),
        webLink(feed.title, ""),
        kind === "podcast" ? "Podcast" : "Video",
        length ? formatLength(length) : "",
      ];
      return `${index + 1}. ${parts.filter(Boolean).join(" · ")}\n`;
    })
    .join("");
}

/** The queued episodes that have an audio address. */
export function playableEpisodes(
  entries: readonly QueuedMedia[],
): QueuedMedia[] {
  return entries.filter(
    ({ item, kind }) =>
      kind === "podcast" && /^https?:\/\//i.test(item.audioUrl ?? ""),
  );
}

/** The queued podcast audio as an extended M3U playlist. */
export function queueToM3u(entries: readonly QueuedMedia[]): string {
  const line = (text: string): string => text.replace(/\s+/g, " ").trim();
  const lines = playableEpisodes(entries).flatMap(({ item, feed }) => [
    // -1 is how the format says that the length is not known.
    `#EXTINF:${Math.round(mediaLengthSeconds(item) ?? -1)},${line(`${feed.title} - ${item.title}`)}`,
    line(item.audioUrl ?? ""),
  ]);
  return ["#EXTM3U", ...lines, ""].join("\n");
}
