/**
 * Where a downloaded podcast episode is written.
 *
 * The layout is one folder level below the configured audio folder — the feed
 * title at download time — then a file named after the episode, its publication
 * day when the feed gave a usable one, and a stable hash of the episode's guid
 * or link. The hash keeps two episodes whose titles sanitize identically apart,
 * and makes a re-download resolve to the same path instead of a numbered copy.
 *
 * Shared by the download service, the downloaded-podcasts table and any test
 * that has to say where a file lives, so the layout exists once.
 */
import { normalizePath } from "obsidian";
import type { FeedItem } from "../types/types";

export const DEFAULT_PODCAST_AUDIO_FOLDER = "RSS Dashboard/Saved podcasts";

/** Keeps a folder-name character legal on every platform that runs Obsidian. */
export function safePathSegment(value: string, fallback: string): string {
  const safe = Array.from(value, (character) =>
    character.charCodeAt(0) < 32 ? "-" : character,
  )
    .join("")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 120)
    .replace(/[. ]+$/g, "");
  return safe && safe !== "." && safe !== ".." ? safe : fallback;
}

/** Two independent 32-bit hashes of the same string, in base 36. */
function stableEpisodeSuffix(guid: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < guid.length; index += 1) {
    const code = guid.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
  }
  return `${(first >>> 0).toString(36)}${(second >>> 0).toString(36)}`;
}

function publicationDate(item: FeedItem): string | null {
  const publishedAt = item.pubDate?.trim();
  if (!publishedAt || !/^\d{4}/.test(publishedAt)) return null;
  const timestamp = Date.parse(publishedAt);
  if (!Number.isFinite(timestamp)) return null;
  const date = new Date(timestamp);
  if (date.getUTCFullYear() < 1970) return null;
  return date.toISOString().slice(0, 10);
}

function audioExtension(item: FeedItem): string {
  const audioUrl = item.audioUrl || item.enclosure?.url || "";
  try {
    const pathname = new URL(audioUrl).pathname;
    const extension = pathname.match(/\.([a-z0-9]{2,5})$/i)?.[1];
    if (extension) return extension.toLowerCase();
  } catch {
    // Fall back to the enclosure's MIME type below.
  }

  const mimeType = item.enclosure?.type?.toLowerCase();
  const extensionByMimeType: Record<string, string> = {
    "audio/aac": "aac",
    "audio/flac": "flac",
    "audio/mp4": "m4a",
    "audio/mpeg": "mp3",
    "audio/ogg": "ogg",
    "audio/opus": "opus",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
  };
  return extensionByMimeType[mimeType ?? ""] ?? "audio";
}

/** The configured folder, normalised to a vault path with no stray slashes. */
export function normalizedPodcastAudioFolder(folder: string): string {
  const configured = folder.trim() || DEFAULT_PODCAST_AUDIO_FOLDER;
  const segments = normalizePath(configured)
    .split("/")
    .filter(Boolean)
    .map((segment) => safePathSegment(segment, ""))
    .filter(Boolean);
  return segments.join("/") || DEFAULT_PODCAST_AUDIO_FOLDER;
}

/** The vault path an episode's audio occupies in this folder. */
export function expectedPodcastAudioPath(
  folder: string,
  item: FeedItem,
): string {
  const podcastFolder = safePathSegment(item.feedTitle, "Podcast");
  const title = safePathSegment(item.title, "Episode");
  const date = publicationDate(item);
  const uniqueSuffix = stableEpisodeSuffix(item.guid || item.link);
  const dateSuffix = date ? ` - ${date}` : "";
  return normalizePath(
    `${folder}/${podcastFolder}/${title}${dateSuffix}-${uniqueSuffix}.${audioExtension(item)}`,
  );
}
