/**
 * Automatic deletion of old podcast downloads (#1915).
 *
 * The rule reads two device-local facts and one synced intent. The intent — on
 * or off, and how many days — is the listener's policy and lives in
 * `settings.media`, so it follows the vault (ADR 0021's split, ADR 0050's
 * reasoning). The facts are about one machine's disk and live in vault-local
 * storage beside the download times: when this device finished each download,
 * and which files the listener told it to keep.
 *
 * A file is eligible only when all of these hold: it is audio inside the
 * configured folder, this device recorded a successful download for it, and
 * that record has reached the configured age — exactly the limit counts. A file
 * with no record, a Keep mark, or a path already queued is never eligible, and
 * with the toggle off the sweep does not run at all. Nothing is invented: an
 * absent record means ineligible, never "expired long ago".
 */
import { normalizePath, type App } from "obsidian";
import type { MediaSettings } from "../types/types";
import { clampPodcastRetentionDays } from "../utils/podcast-retention-days";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";
import { buildPodcastDownloadInventory } from "./podcast-download-inventory";
import { indexedPodcastAudioFolder } from "./podcast-download-paths";
import { renamedVaultPath } from "./podcast-download-rename";

/** Keep marks: a device-local fact, keyed by normalized vault path. */
export const PODCAST_KEPT_DOWNLOADS_KEY = "rss-podcast-kept-downloads";

export const PODCAST_RETENTION_DAY_MS = 86_400_000;

const KEPT_VERSION = 1;

interface StoredKeptDownloads {
  version: number;
  paths: string[];
}

/** Reads a stored keep list, keeping only the entries this version understands. */
function parseKeptPaths(stored: unknown): string[] {
  if (!stored || typeof stored !== "object") return [];
  const candidate = stored as Partial<StoredKeptDownloads>;
  if (candidate.version !== KEPT_VERSION) return [];
  if (!Array.isArray(candidate.paths)) return [];

  const kept = new Set<string>();
  for (const path of candidate.paths) {
    if (typeof path !== "string" || path.length === 0) continue;
    kept.add(normalizePath(path));
  }
  return [...kept];
}

/**
 * The files this device's listener marked Keep.
 *
 * A mark is a fact about one machine, like the download time, so it lives in
 * vault-local storage rather than `data.json`: `media` merges as a single
 * group, and a settings conflict on another device must not be able to
 * resurrect a Keep that was never chosen there.
 */
export class PodcastKeptDownloadsStore {
  private loaded: string[] | null = null;

  constructor(private readonly app: App) {}

  isKept(path: string): boolean {
    return this.kept().includes(normalizePath(path));
  }

  /** Marks or clears a file, returning whether the mark actually changed. */
  setKept(path: string, kept: boolean): boolean {
    const normalized = normalizePath(path);
    const paths = this.kept();
    const index = paths.indexOf(normalized);
    if (kept === (index !== -1)) return false;

    if (kept) paths.push(normalized);
    else paths.splice(index, 1);
    saveVaultLocalStorage(this.app, PODCAST_KEPT_DOWNLOADS_KEY, {
      version: KEPT_VERSION,
      paths,
    });
    return true;
  }

  /** Moves the marks of a renamed file or folder to their new paths. */
  followRename(oldPath: string, newPath: string): void {
    const paths = this.kept();
    let changed = false;
    paths.forEach((path, index) => {
      const moved = renamedVaultPath(path, oldPath, newPath);
      if (moved === null) return;
      paths[index] = moved;
      changed = true;
    });
    if (!changed) return;
    saveVaultLocalStorage(this.app, PODCAST_KEPT_DOWNLOADS_KEY, {
      version: KEPT_VERSION,
      paths,
    });
  }

  /** The marked files, in the order they were marked. */
  keptPaths(): string[] {
    return [...this.kept()];
  }

  private kept(): string[] {
    if (!this.loaded) {
      this.loaded = parseKeptPaths(
        loadVaultLocalStorage(this.app, PODCAST_KEPT_DOWNLOADS_KEY),
      );
    }
    return this.loaded;
  }
}

/** A file the list shows, reduced to what the retention rule reads. */
export interface PodcastDownloadAge {
  path: string;
  downloadedAt: number | null;
}

/**
 * What a row says about its own expiry: `3 days left`, `today` inside the final
 * 24 hours, or `expired` once past due. Whole days are counted down, so the
 * suffix understates rather than overstates how long a file has left.
 */
export function podcastDownloadCountdown(
  downloadedAt: number,
  days: number,
  now: number,
): string {
  const remaining = downloadedAt + days * PODCAST_RETENTION_DAY_MS - now;
  if (remaining <= 0) return "expired";
  const wholeDays = Math.floor(remaining / PODCAST_RETENTION_DAY_MS);
  if (wholeDays < 1) return "today";
  if (wholeDays < 2) return "tomorrow";
  return `${wholeDays} days left`;
}

/** Whether the record has reached the configured age; the limit itself counts. */
export function isPodcastDownloadExpired(
  downloadedAt: number,
  days: number,
  now: number,
): boolean {
  return downloadedAt + days * PODCAST_RETENTION_DAY_MS <= now;
}

export interface PodcastRetentionSweepInput {
  enabled: boolean;
  days: number;
  now: number;
  rows: readonly PodcastDownloadAge[];
  isKept(path: string): boolean;
  isPending(path: string): boolean;
}

/**
 * The files automatic deletion should queue, in the order the list shows them.
 * Pure: the caller decides what the vault holds and what a queued file is.
 */
export function selectExpiredPodcastDownloads(
  input: PodcastRetentionSweepInput,
): string[] {
  if (!input.enabled) return [];
  const days = clampPodcastRetentionDays(input.days);
  return input.rows
    .filter(
      (row) =>
        row.downloadedAt !== null &&
        !input.isKept(row.path) &&
        !input.isPending(row.path) &&
        isPodcastDownloadExpired(row.downloadedAt, days, input.now),
    )
    .map((row) => row.path);
}

/** Where the download times are read. The service owns writing them. */
export interface PodcastDownloadRecordReader {
  getDownloadedAt(path: string): number | null;
}

/** The shared pending-delete set automatic deletion queues through. */
export interface PodcastDownloadQueue {
  queueDeletePaths(paths: readonly string[]): number;
  isPathDeletionPending(path: string): boolean;
}

export interface PodcastRetentionDependencies {
  app: App;
  /** The podcast audio folder setting, as it is right now. */
  getFolder(): string;
  /** The live media settings; read per call, never captured on construction. */
  getMedia(): MediaSettings | undefined;
  records?: PodcastDownloadRecordReader;
  downloads?: PodcastDownloadQueue;
  /** Injected only by tests; production reads the shared vault-local store. */
  kept?: PodcastKeptDownloadsStore;
  isReadOnlyStorage?(): boolean;
  now?(): number;
}

/**
 * The one retention rule. The launch sweep and the Media settings control both
 * ask it, so turning the setting on and starting Obsidian cannot disagree about
 * which files are old.
 */
export class PodcastDownloadRetention {
  private readonly keptStore: PodcastKeptDownloadsStore;

  constructor(private readonly deps: PodcastRetentionDependencies) {
    this.keptStore = deps.kept ?? new PodcastKeptDownloadsStore(deps.app);
  }

  get enabled(): boolean {
    return this.deps.getMedia()?.podcastDownloadAutoDelete === true;
  }

  /** The window in days, clamped so a stored 0 can never mean "everything". */
  get days(): number {
    return clampPodcastRetentionDays(
      this.deps.getMedia()?.podcastDownloadRetentionDays,
    );
  }

  isKept(path: string): boolean {
    return this.keptStore.isKept(path);
  }

  setKept(path: string, kept: boolean): boolean {
    if (this.deps.isReadOnlyStorage?.()) return false;
    return this.keptStore.setKept(path, kept);
  }

  followRename(oldPath: string, newPath: string): void {
    this.keptStore.followRename(oldPath, newPath);
  }

  /**
   * The countdown a row shows beside its title, or null when the row has
   * nothing to say: no record for it on this device, a Keep mark, or the rule
   * turned off.
   */
  expiryLabel(row: PodcastDownloadAge): string | null {
    if (!this.enabled || row.downloadedAt === null) return null;
    if (this.isKept(row.path)) return null;
    return podcastDownloadCountdown(row.downloadedAt, this.days, this.now());
  }

  /**
   * Queues every eligible file through the shared pending-delete set, so an
   * automatic deletion keeps the same neutral Undo and the same trash
   * finalization a manual one has. Returns how many files it queued.
   */
  sweep(): number {
    const downloads = this.deps.downloads;
    if (!downloads || !this.enabled) return 0;

    const paths = selectExpiredPodcastDownloads({
      enabled: true,
      days: this.days,
      now: this.now(),
      rows: this.folderRows(),
      isKept: (path) => this.isKept(path),
      isPending: (path) => downloads.isPathDeletionPending(path),
    });
    if (paths.length === 0) return 0;
    return downloads.queueDeletePaths(paths);
  }

  /**
   * Every file the Downloaded podcasts list would show, which is exactly the
   * audio inside the configured folder. A path the vault index does not know
   * and a file that is not audio are never candidates.
   */
  private folderRows(): PodcastDownloadAge[] {
    const inventory = buildPodcastDownloadInventory({
      folder: indexedPodcastAudioFolder(this.deps.app, this.deps.getFolder()),
      files: this.deps.app.vault.getFiles().map((file) => ({
        path: file.path,
        size: file.stat?.size ?? 0,
      })),
      episodes: [],
      downloadedAt: (path) => this.deps.records?.getDownloadedAt(path) ?? null,
    });
    return inventory.groups.flatMap((group) =>
      group.rows.map((row) => ({
        path: row.path,
        downloadedAt: row.downloadedAt,
      })),
    );
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }
}
