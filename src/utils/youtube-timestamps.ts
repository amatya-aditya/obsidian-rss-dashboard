import { formatChapterTime } from "./podcast-chapters";
import { isYouTubeVideoId, youTubeWatchUrl } from "./youtube-embed";

export interface YouTubeTimestamp {
  video: string;
  seconds: number;
  feed?: string;
  guid?: string;
}

export type YouTubeTimestampIdentity = Omit<YouTubeTimestamp, "seconds">;

export interface YouTubeTimestampMarker {
  start: number;
  description: string;
}

export const YOUTUBE_SEEK_ACTION = "seek-youtube";
const URI = "obsidian://rss-dashboard?";
const SECTION = "## Timestamps";

function validSeconds(value: string | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const seconds = Number(value);
  return Number.isSafeInteger(seconds) ? seconds : null;
}

export function parseYouTubeTimestamp(
  params: Record<string, string | undefined>,
): YouTubeTimestamp | null {
  const video = params.video;
  const seconds = validSeconds(params.time);
  if (!video || !isYouTubeVideoId(video) || seconds === null) return null;
  const timestamp: YouTubeTimestamp = { video, seconds };
  if (params.feed) timestamp.feed = params.feed;
  if (params.guid) timestamp.guid = params.guid;
  return timestamp;
}

export function parseYouTubeTimestampLink(
  href: string,
): YouTubeTimestamp | null {
  if (!href.startsWith(URI)) return null;
  const params = new URLSearchParams(href.slice(URI.length));
  if (params.get("uriAction") !== YOUTUBE_SEEK_ACTION) return null;
  return parseYouTubeTimestamp(Object.fromEntries(params));
}

function fenceAfter(line: string, fence: string | null): string | null {
  const mark = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line.trimEnd());
  if (!mark) return fence;
  const [, delimiter = "", trailing = ""] = mark;
  if (!fence) return delimiter;
  return delimiter.startsWith(fence) && !trailing.trim() ? null : fence;
}

function timestampSection(note: string): { start: number; end: number } | null {
  const lines = note.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let offset = 0;
  let start: number | null = null;
  let fence: string | null = null;
  let frontmatter = lines[0]?.trimEnd() === "---";
  for (const line of lines) {
    const lineStart = offset;
    offset += line.length;
    if (frontmatter) {
      if (lineStart !== 0 && /^(?:---|\.\.\.)\s*$/.test(line)) {
        frontmatter = false;
      }
      continue;
    }
    const priorFence = fence;
    fence = fenceAfter(line, fence);
    if (priorFence || fence) continue;
    const heading = /^ {0,3}(#{1,6})[ \t]+(.+)$/.exec(line.trimEnd());
    if (!heading) continue;
    const [, hashes = "", title = ""] = heading;
    if (start !== null && hashes.length <= 2) {
      return { start, end: lineStart };
    }
    if (hashes === "##" && title.replace(/[ \t]+#+$/, "") === "Timestamps") {
      start = offset;
    }
  }
  return start === null ? null : { start, end: note.length };
}

export function appendYouTubeTimestamp(
  note: string,
  timestamp: YouTubeTimestamp,
): { offset: number; text: string; cursor: number } {
  const section = timestampSection(note);
  const newline = note.includes("\r\n") ? "\r\n" : "\n";
  const offset = section?.end ?? note.length;
  const before = note.slice(0, offset);
  const params = new URLSearchParams({
    uriAction: YOUTUBE_SEEK_ACTION,
    video: timestamp.video,
    time: String(timestamp.seconds),
  });
  if (timestamp.feed) params.set("feed", timestamp.feed);
  if (timestamp.guid) params.set("guid", timestamp.guid);
  const marker =
    `[${formatChapterTime(timestamp.seconds)}](${URI}${params.toString()}) ` +
    `[YouTube](${youTubeWatchUrl(timestamp.video)}&t=${timestamp.seconds}s) - `;
  const missingBreak =
    before.length > 0 && !before.endsWith(newline) ? newline : "";
  const heading = section
    ? ""
    : (before ? newline : "") + SECTION + newline + newline;
  const insertion = missingBreak + heading + marker;
  return {
    offset,
    text: insertion + newline + (offset < note.length ? newline : ""),
    cursor: offset + insertion.length,
  };
}

export function parseYouTubeTimestampLine(
  line: string,
): { timestamp: YouTubeTimestamp; description: string } | null {
  const match =
    /^\[[\d:]+\]\((obsidian:\/\/rss-dashboard\?[^\s)]+)\)[ \t]+\[YouTube\]\((https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}&t=\d+s)\)[ \t]+-[ \t]*(.*)$/.exec(
      line,
    );
  if (!match) return null;
  const [, link = "", youtubeLink = "", description = ""] = match;
  const timestamp = parseYouTubeTimestampLink(link);
  if (!timestamp) return null;
  const expected = `${youTubeWatchUrl(timestamp.video)}&t=${timestamp.seconds}s`;
  if (youtubeLink !== expected) return null;
  return { timestamp, description: description.trim() };
}

export function parseYouTubeTimestampMarkers(
  note: string,
  video: string,
): YouTubeTimestampMarker[] {
  const section = timestampSection(note);
  if (!section) return [];
  let fence: string | null = null;
  return note
    .slice(section.start, section.end)
    .split(/\r?\n/)
    .flatMap((line) => {
      const priorFence = fence;
      fence = fenceAfter(line, fence);
      if (priorFence || fence) return [];
      const parsed = parseYouTubeTimestampLine(line);
      return parsed && parsed.timestamp.video === video
        ? [{ start: parsed.timestamp.seconds, description: parsed.description }]
        : [];
    });
}
