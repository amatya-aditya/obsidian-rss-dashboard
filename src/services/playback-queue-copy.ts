import type { App } from "obsidian";
import type { RssDashboardSettings } from "../types/types";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";
import { hasNewerQueue, mergePlaybackQueues } from "./playback-queue";

const QUEUE_COPY_STORAGE_KEY = "rss-dashboard-playback-queue";

/**
 * Joins the loaded queue with this device's copy. Sync replaces the settings
 * file whole, so a file that arrived while Obsidian was closed can lack the
 * changes made here (#2295). Returns whether the copy had something new.
 *
 * The copy outlives an uninstall, so a new install must not take it: the feeds
 * it names are gone (#2398). The first save replaces it. Until then it stays,
 * for a settings file that Sync still delivers.
 */
export function joinQueueCopy(
  app: App,
  settings: RssDashboardSettings,
  isNewInstall: boolean,
): boolean {
  if (isNewInstall) return false;
  let copy: unknown;
  try {
    copy = loadVaultLocalStorage(app, QUEUE_COPY_STORAGE_KEY);
  } catch {
    // Without the copy, the file's queue stands.
  }
  const loaded = settings.playbackQueue;
  const joined = mergePlaybackQueues(loaded, copy);
  if (joined) settings.playbackQueue = joined;
  else delete settings.playbackQueue;
  return hasNewerQueue(copy, loaded);
}

/** Keeps what this device just saved. */
export function saveQueueCopy(app: App, written: RssDashboardSettings): void {
  saveVaultLocalStorage(
    app,
    QUEUE_COPY_STORAGE_KEY,
    written.playbackQueue ?? null,
  );
}
