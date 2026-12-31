/**
 * When this device finished writing each downloaded episode.
 *
 * A download time is a fact about the device, not the vault (ADR 0021's
 * reasoning): the audio may arrive on a second device by sync without ever
 * being downloaded there, and a sync conflict must not be able to erase the
 * ages that a later retention feature reads (#1915). The record therefore lives
 * in vault-local storage, never in `data.json` and never in an export bundle.
 *
 * The record is metadata only. The Downloaded podcasts list is derived from
 * the files in the folder (ADR 0048) and shows a row whether or not this device
 * has a record for it; only a retention rule may care that the time is absent.
 */
import { normalizePath, type App } from "obsidian";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";
import { renamedVaultPath } from "./podcast-download-rename";

export const PODCAST_DOWNLOAD_RECORDS_KEY = "rss-podcast-download-times";

const RECORDS_VERSION = 1;

interface StoredPodcastDownloadRecords {
  version: number;
  entries: Record<string, number>;
}

function emptyRecords(): StoredPodcastDownloadRecords {
  return { version: RECORDS_VERSION, entries: {} };
}

function isUsableTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** Reads a stored value, keeping only the entries this version understands. */
function parseRecords(stored: unknown): StoredPodcastDownloadRecords {
  if (!stored || typeof stored !== "object") return emptyRecords();
  const candidate = stored as Partial<StoredPodcastDownloadRecords>;
  if (candidate.version !== RECORDS_VERSION) return emptyRecords();
  const entries = candidate.entries;
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
    return emptyRecords();
  }

  const usable: Record<string, number> = {};
  for (const [path, time] of Object.entries(entries)) {
    if (isUsableTime(time)) usable[normalizePath(path)] = time;
  }
  return { version: RECORDS_VERSION, entries: usable };
}

export class PodcastDownloadRecordStore {
  private loaded: StoredPodcastDownloadRecords | null = null;

  constructor(
    private readonly app: App,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** This device's successful download time for a file, or null. */
  getDownloadedAt(path: string): number | null {
    const entries = this.records().entries;
    return entries[normalizePath(path)] ?? null;
  }

  /** Every file this device downloaded, wherever it is now. */
  paths(): string[] {
    return Object.keys(this.records().entries);
  }

  /** Records a completed download, returning the time it stored. */
  record(path: string, at: number = this.now()): number {
    const records = this.records();
    records.entries[normalizePath(path)] = at;
    this.persist();
    return at;
  }

  forget(path: string): void {
    this.forgetMany([path]);
  }

  forgetMany(paths: readonly string[]): void {
    const records = this.records();
    let changed = false;
    for (const path of paths) {
      const normalized = normalizePath(path);
      if (records.entries[normalized] === undefined) continue;
      delete records.entries[normalized];
      changed = true;
    }
    if (changed) this.persist();
  }

  /** Moves the times of a renamed file or folder to their new paths. */
  followRename(oldPath: string, newPath: string): void {
    const { entries } = this.records();
    let changed = false;
    for (const [path, time] of Object.entries(entries)) {
      const moved = renamedVaultPath(path, oldPath, newPath);
      if (moved === null) continue;
      delete entries[path];
      entries[moved] = time;
      changed = true;
    }
    if (changed) this.persist();
  }

  private records(): StoredPodcastDownloadRecords {
    if (!this.loaded) {
      this.loaded = parseRecords(
        loadVaultLocalStorage(this.app, PODCAST_DOWNLOAD_RECORDS_KEY),
      );
    }
    return this.loaded;
  }

  private persist(): void {
    saveVaultLocalStorage(
      this.app,
      PODCAST_DOWNLOAD_RECORDS_KEY,
      this.loaded ?? emptyRecords(),
    );
  }
}
