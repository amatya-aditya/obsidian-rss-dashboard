import type { App } from "obsidian";
import type { RssDashboardSettings } from "../types/types";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";
import {
  hasNewerDeletedArticles,
  mergeDeletedArticles,
} from "./deleted-articles";

const DELETED_ARTICLES_COPY_STORAGE_KEY = "rss-dashboard-deleted-articles";

/**
 * Joins the loaded record of deleted articles with this device's copy. Sync
 * replaces the settings file whole, so a file that arrived while Obsidian was
 * closed can lack the deletes made here (#2407). Returns whether the copy had
 * something new. A new install does not take the copy an uninstall left behind,
 * as with the queue (#2398).
 */
export function joinDeletedArticlesCopy(
  app: App,
  settings: RssDashboardSettings,
  isNewInstall: boolean,
): boolean {
  if (isNewInstall) return false;
  let copy: unknown;
  try {
    copy = loadVaultLocalStorage(app, DELETED_ARTICLES_COPY_STORAGE_KEY);
  } catch {
    // Without the copy, the file's record stands.
  }
  const loaded = settings.deletedArticles;
  const joined = mergeDeletedArticles(loaded, copy);
  if (joined) settings.deletedArticles = joined;
  else delete settings.deletedArticles;
  return hasNewerDeletedArticles(copy, loaded);
}

/** Keeps what this device just saved. */
export function saveDeletedArticlesCopy(
  app: App,
  written: RssDashboardSettings,
): void {
  saveVaultLocalStorage(
    app,
    DELETED_ARTICLES_COPY_STORAGE_KEY,
    written.deletedArticles ?? null,
  );
}
