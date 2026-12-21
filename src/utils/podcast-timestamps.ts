import { formatChapterTime } from "./podcast-chapters";

export interface PodcastTimestampEpisode {
  feed: string;
  guid: string;
}

export interface PodcastTimestamp extends PodcastTimestampEpisode {
  seconds: number;
}

const SECTION = "## Timestamps";
const URI = "obsidian://rss-dashboard?";
export const PODCAST_SEEK_ACTION = "seek-podcast";

export function parsePodcastTimestamp(
  params: Record<string, string | undefined>,
): PodcastTimestamp | null {
  const { feed, guid, time } = params;
  if (!feed || !guid || !time || !/^\d+$/.test(time)) return null;
  const seconds = Number(time);
  return Number.isSafeInteger(seconds) ? { feed, guid, seconds } : null;
}

export function parsePodcastTimestampLink(
  href: string,
): PodcastTimestamp | null {
  if (!href.startsWith(URI)) return null;
  const params = new URLSearchParams(href.slice(URI.length));
  return params.get("uriAction") === PODCAST_SEEK_ACTION
    ? parsePodcastTimestamp(Object.fromEntries(params))
    : null;
}

export function samePodcastEpisode(
  first: PodcastTimestampEpisode,
  second: PodcastTimestampEpisode,
): boolean {
  return first.feed === second.feed && first.guid === second.guid;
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

export function appendPodcastTimestamp(
  note: string,
  timestamp: PodcastTimestamp,
) {
  const section = timestampSection(note);
  const newline = note.includes("\r\n") ? "\r\n" : "\n";
  const offset = section?.end ?? note.length;
  const before = note.slice(0, offset);
  const params = new URLSearchParams({
    uriAction: PODCAST_SEEK_ACTION,
    feed: timestamp.feed,
    guid: timestamp.guid,
    time: String(timestamp.seconds),
  });
  const marker =
    "[" +
    formatChapterTime(timestamp.seconds) +
    "](" +
    URI +
    params.toString() +
    ") - ";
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

export function parsePodcastTimestampLine(line: string) {
  const match =
    /^\[[\d:]+\]\((obsidian:\/\/rss-dashboard\?[^\s)]+)\) -[ \t]*(.*)$/.exec(
      line,
    );
  if (!match) return null;
  const [, link = "", description = ""] = match;
  const timestamp = parsePodcastTimestampLink(link);
  return timestamp ? { timestamp, description: description.trim() } : null;
}

export function parsePodcastTimestampMarkers(
  note: string,
  episode: PodcastTimestampEpisode,
): { start: number; description: string }[] {
  // Only RSS Dashboard timestamp links in the section belong on this seek bar.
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
      const parsed = parsePodcastTimestampLine(line);
      return parsed && samePodcastEpisode(parsed.timestamp, episode)
        ? [{ start: parsed.timestamp.seconds, description: parsed.description }]
        : [];
    });
}
