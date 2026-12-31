/**
 * The podcast files waiting to go to the trash when the session ends.
 *
 * Obsidian tears a vault window down without letting an `onunload` write
 * finish, so an in-memory queue silently lost its paths (#1912 manual check:
 * a queued file survived the window closing). The queue therefore lives in
 * vault-local storage — device-specific like the download times — and the next
 * load finishes whatever the previous session could not.
 */
import { normalizePath, type App } from "obsidian";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";

export const PODCAST_DELETION_QUEUE_KEY = "rss-podcast-pending-deletions";

const QUEUE_VERSION = 1;

interface StoredPodcastDeletionQueue {
  version: number;
  paths: string[];
}

/** Reads a stored queue, keeping only the entries this version understands. */
function parseQueue(stored: unknown): string[] {
  if (!stored || typeof stored !== "object") return [];
  const candidate = stored as Partial<StoredPodcastDeletionQueue>;
  if (candidate.version !== QUEUE_VERSION) return [];
  if (!Array.isArray(candidate.paths)) return [];

  const seen = new Set<string>();
  for (const path of candidate.paths) {
    if (typeof path !== "string" || path.length === 0) continue;
    seen.add(normalizePath(path));
  }
  return [...seen];
}

export class PodcastDeletionQueue {
  constructor(private readonly app: App) {}

  /** The files a previous session queued for the trash. */
  load(): string[] {
    return parseQueue(
      loadVaultLocalStorage(this.app, PODCAST_DELETION_QUEUE_KEY),
    );
  }

  /** Replaces the queue; an empty list removes the stored entry. */
  save(paths: readonly string[]): void {
    if (paths.length === 0) {
      saveVaultLocalStorage(this.app, PODCAST_DELETION_QUEUE_KEY, null);
      return;
    }
    const queue: StoredPodcastDeletionQueue = {
      version: QUEUE_VERSION,
      paths: parseQueue({ version: QUEUE_VERSION, paths: [...paths] }),
    };
    saveVaultLocalStorage(this.app, PODCAST_DELETION_QUEUE_KEY, queue);
  }
}
