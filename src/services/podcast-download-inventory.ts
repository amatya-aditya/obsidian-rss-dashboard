/**
 * What the Downloaded podcasts list shows.
 *
 * The listing is derived from the audio files inside the configured podcast
 * folder, never from a record of what the plugin downloaded (ADR 0048), so a
 * file that arrived by sync, was dropped in by hand, or was left behind by an
 * earlier folder or feed name still appears and can still be deleted. The only
 * stored thing this model reads is the device-local download time, which is
 * carried on a row when this device recorded one and never decides whether the
 * row is shown.
 */
import { normalizePath } from "obsidian";
import type { FeedItem } from "../types/types";
import {
  expectedPodcastAudioPath,
  normalizedPodcastAudioFolder,
} from "./podcast-download-paths";

/**
 * Extensions the downloader itself can write — including its `audio` fallback
 * for an enclosure with no usable URL extension or MIME type — plus the
 * containers podcast hosts serve most often. Nothing is sniffed: a vault file's
 * type is not reliably available, and the table must be able to explain itself.
 */
export const PODCAST_AUDIO_EXTENSIONS = [
  "mp3",
  "m4a",
  "m4b",
  "aac",
  "ogg",
  "oga",
  "opus",
  "flac",
  "wav",
  "weba",
  "audio",
] as const;

/**
 * How many rows a group renders before offering to reveal the rest. Kept small
 * so a folder with many shows still leaves the rest of the settings tab in
 * view, and roomy enough that a normal show needs no second click.
 */
export const PODCAST_DOWNLOAD_INITIAL_ROWS = 5;

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const AUDIO_EXTENSION_SET: ReadonlySet<string> = new Set(
  PODCAST_AUDIO_EXTENSIONS,
);

/**
 * A download's own suffix. Only this shape is stripped: a bare `-<hash>` tail
 * cannot be told from the last word of a name the listener chose, and eating
 * that word would mislabel the row and could make two rows indistinguishable.
 */
const DATED_SUFFIX = /^(.*?) - \d{4}-\d{2}-\d{2}-([a-z0-9]+)$/;
const FILE_NAME_DATE = / - (\d{4}-\d{2}-\d{2})-[a-z0-9]+$/;

/** A vault file, reduced to what the table needs to describe a row. */
export interface PodcastInventoryFile {
  path: string;
  size: number;
}

export interface PodcastDownloadRow {
  path: string;
  title: string;
  size: number;
  /** The episode this file belongs to, when its path matches one. */
  episode: FeedItem | null;
  /** Epoch ms of this device's successful download, or null when unrecorded. */
  downloadedAt: number | null;
  /**
   * The episode's publication day: the date in the filename when it carries
   * one, otherwise the matched episode's own date. Null when neither exists.
   */
  date: number | null;
}

export interface PodcastDownloadGroup {
  /** First folder below the audio folder, or "" for files in the folder itself. */
  directory: string;
  label: string;
  rows: PodcastDownloadRow[];
  /** Every file in the group, including rows a render has not revealed yet. */
  fileCount: number;
  totalSize: number;
}

export interface PodcastDownloadInventory {
  groups: PodcastDownloadGroup[];
  fileCount: number;
  totalSize: number;
}

export interface PodcastDownloadInventoryInput {
  /** The configured podcast audio folder, as the setting holds it. */
  folder: string;
  files: readonly PodcastInventoryFile[];
  /** Every known episode; only those with audio can own a file. */
  episodes: readonly FeedItem[];
  downloadedAt?: (path: string) => number | null;
}

function baseName(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? path : path.slice(slash + 1);
}

function withoutExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot <= 0 ? fileName : fileName.slice(0, dot);
}

function fileExtension(path: string): string {
  const fileName = baseName(path);
  const dot = fileName.lastIndexOf(".");
  return dot === -1 ? "" : fileName.slice(dot + 1).toLowerCase();
}

/** Whether a vault path is an audio file the table lists. */
export function isPodcastAudioPath(path: string): boolean {
  return AUDIO_EXTENSION_SET.has(fileExtension(path));
}

/**
 * The title a row shows for a file no episode claims. A download's name is
 * `<title>[ - YYYY-MM-DD]-<hash>`; anything else is the user's own file and
 * keeps the name they gave it, because stripping an arbitrary `-suffix` would
 * eat the last word of ordinary titles like `this-is-episode`.
 */
export function podcastDownloadTitle(path: string): string {
  const name = withoutExtension(baseName(path));
  const dated = name.match(DATED_SUFFIX);
  const stripped = dated?.[1]?.trim() ?? "";
  return stripped || name;
}

function downloadDate(path: string): number | null {
  const match = withoutExtension(baseName(path)).match(FILE_NAME_DATE);
  if (!match) return null;
  const parsed = Date.parse(`${match[1]}T00:00:00.000Z`);
  return Number.isFinite(parsed) ? parsed : null;
}

function compareText(first: string, second: string): number {
  return first.localeCompare(second, undefined, { sensitivity: "base" });
}

function compareRows(first: PodcastDownloadRow, second: PodcastDownloadRow) {
  if (first.date !== null && second.date === null) return -1;
  if (first.date === null && second.date !== null) return 1;
  if (
    first.date !== null &&
    second.date !== null &&
    first.date !== second.date
  ) {
    return second.date - first.date;
  }
  return compareText(first.title, second.title);
}

/**
 * The short day a row shows before its title, e.g. `Nov 29`. Committed to UTC
 * so a filename date (midnight UTC) and a feed date render the same day
 * everywhere. An unknown date renders as an empty string, never a guess.
 */
export function formatDownloadDate(date: number | null): string {
  if (date === null) return "";
  const value = new Date(date);
  const month = MONTH_LABELS[value.getUTCMonth()] ?? "";
  return `${month} ${value.getUTCDate()}`;
}

/** The episode's publication day, when the feed gave a usable one. */
function episodeDate(episode: FeedItem | null): number | null {
  const publishedAt = episode?.pubDate?.trim();
  if (!publishedAt) return null;
  const parsed = Date.parse(publishedAt);
  return Number.isFinite(parsed) ? parsed : null;
}

function episodeIndex(
  folder: string,
  episodes: readonly FeedItem[],
): Map<string, FeedItem> {
  const byPath = new Map<string, FeedItem>();
  for (const episode of episodes) {
    if (!episode.audioUrl && !episode.enclosure?.url) continue;
    byPath.set(expectedPodcastAudioPath(folder, episode), episode);
  }
  return byPath;
}

/** Builds the table's model from the files inside the configured folder. */
export function buildPodcastDownloadInventory(
  input: PodcastDownloadInventoryInput,
): PodcastDownloadInventory {
  const folder = normalizedPodcastAudioFolder(input.folder);
  const prefix = `${folder}/`;
  const rootLabel = folder.split("/").pop() || folder;
  const episodesByPath = episodeIndex(folder, input.episodes);
  const groupsByDirectory = new Map<string, PodcastDownloadRow[]>();

  for (const file of input.files) {
    const path = normalizePath(file.path);
    if (!path.startsWith(prefix)) continue;
    if (!isPodcastAudioPath(path)) continue;

    const relative = path.slice(prefix.length);
    const separator = relative.indexOf("/");
    const directory = separator === -1 ? "" : relative.slice(0, separator);
    const episode = episodesByPath.get(path) ?? null;

    const rows = groupsByDirectory.get(directory) ?? [];
    rows.push({
      path,
      title: episode?.title?.trim() || podcastDownloadTitle(path),
      size: file.size,
      episode,
      downloadedAt: input.downloadedAt?.(path) ?? null,
      date: downloadDate(path) ?? episodeDate(episode),
    });
    groupsByDirectory.set(directory, rows);
  }

  const groups: PodcastDownloadGroup[] = [...groupsByDirectory.entries()]
    .map(([directory, rows]) => ({
      directory,
      label: directory || rootLabel,
      rows: rows.sort(compareRows),
      fileCount: rows.length,
      totalSize: rows.reduce((total, row) => total + row.size, 0),
    }))
    .sort((first, second) => {
      if (first.directory === "") return 1;
      if (second.directory === "") return -1;
      return compareText(first.label, second.label);
    });

  return {
    groups,
    fileCount: groups.reduce((total, group) => total + group.fileCount, 0),
    totalSize: groups.reduce((total, group) => total + group.totalSize, 0),
  };
}
