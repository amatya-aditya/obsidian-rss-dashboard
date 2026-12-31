/**
 * What the Downloaded podcasts list shows.
 *
 * The listing is derived from files in the configured podcast folder. Known
 * audio extensions remain folder-derived; a non-audio endpoint suffix is
 * included only for an exact path derived from a known episode or an exact
 * device-local download record. This preserves legacy downloads without
 * exposing unrelated files with the same suffix. A folder that differs only in
 * case still counts as the episode's path where the file system says it is the
 * same folder.
 */
import { normalizePath } from "obsidian";
import type { FeedItem } from "../types/types";
import {
  expectedPodcastAudioPath,
  legacyExpectedPodcastAudioPath,
  normalizedPodcastAudioFolder,
  PODCAST_AUDIO_EXTENSIONS,
} from "./podcast-download-paths";
import { folderCaseKey } from "../utils/vault-files";
export { PODCAST_AUDIO_EXTENSIONS } from "./podcast-download-paths";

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
  /** False for a download left outside the configured folder. */
  inFolder: boolean;
}

export interface PodcastDownloadGroup {
  /**
   * First folder below the audio folder, or "" for files in the folder itself.
   * For a download outside it, the file's own folder.
   */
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
  /**
   * Also list files this device downloaded that are outside the folder. The
   * list wants them; automatic deletion must not (#2430).
   */
  includeRecordedElsewhere?: boolean;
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

/** Whether a vault path has a recognized audio extension. */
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
    byPath.set(
      folderCaseKey(expectedPodcastAudioPath(folder, episode)),
      episode,
    );
    byPath.set(
      folderCaseKey(legacyExpectedPodcastAudioPath(folder, episode)),
      episode,
    );
  }
  return byPath;
}

/** The feed folder and filename: what a download keeps in any audio folder. */
function downloadTail(path: string): string {
  return folderCaseKey(path.split("/").slice(-2).join("/"));
}

/** Builds the table's model from the files inside the configured folder. */
export function buildPodcastDownloadInventory(
  input: PodcastDownloadInventoryInput,
): PodcastDownloadInventory {
  const folder = normalizedPodcastAudioFolder(input.folder);
  const prefix = `${folder}/`;
  const rootLabel = folder.split("/").pop() || folder;
  const episodesByPath = episodeIndex(folder, input.episodes);
  const episodesByTail = new Map(
    [...episodesByPath].map(([path, episode]) => [downloadTail(path), episode]),
  );
  const findEpisode = (path: string, inFolder: boolean): FeedItem | null =>
    (inFolder
      ? episodesByPath.get(folderCaseKey(path))
      : episodesByTail.get(downloadTail(path))) ?? null;
  const groupsByDirectory = new Map<string, PodcastDownloadRow[]>();

  for (const file of input.files) {
    const path = normalizePath(file.path);
    const inFolder = path.startsWith(prefix);
    if (!inFolder && !input.includeRecordedElsewhere) continue;
    const downloadedAt = input.downloadedAt?.(path) ?? null;
    if (!inFolder && downloadedAt === null) continue;
    const episode = findEpisode(path, inFolder);
    if (!isPodcastAudioPath(path) && !episode && downloadedAt === null) {
      continue;
    }

    const relative = inFolder
      ? path.slice(prefix.length)
      : path.split("/").slice(-2).join("/");
    const separator = relative.indexOf("/");
    const directory = separator === -1 ? "" : relative.slice(0, separator);

    const rows = groupsByDirectory.get(directory) ?? [];
    rows.push({
      path,
      title: episode?.title?.trim() || podcastDownloadTitle(path),
      size: file.size,
      episode,
      downloadedAt,
      date: downloadDate(path) ?? episodeDate(episode),
      inFolder,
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
