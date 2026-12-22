import { normalizePath } from "obsidian";
import type {
  DeprecatedStorageMode,
  V2MigrationDestination,
} from "./feed-storage-importer";

/** The visible folder ADR 0053 recommends for a migrated vault. */
export const VISIBLE_MIGRATION_FOLDER = "RSS Dashboard/Feed storage";
const HIDDEN_MIGRATION_FOLDER = ".rss-dashboard-data-v2";

/** What a destination is chosen from and checked against. */
export interface MigrationSource {
  mode: DeprecatedStorageMode;
  storageFolder: string;
  configDir: string;
}

/** True when any part of the path starts with a dot, or the path is empty. */
export function isHiddenFolder(folder: string): boolean {
  const path = normalizePath(folder.trim());
  return (
    path === "" ||
    path === "/" ||
    path.split("/").some((segment) => segment.startsWith("."))
  );
}

/** A vault in hidden storage is offered another hidden folder (ADR 0053). */
export function defaultMigrationFolder(source: MigrationSource): string {
  return isHiddenFolder(source.storageFolder)
    ? HIDDEN_MIGRATION_FOLDER
    : VISIBLE_MIGRATION_FOLDER;
}

/** Why the folder cannot be a destination, or null when it can. */
export function migrationFolderProblem(
  folder: string,
  source: MigrationSource,
): string | null {
  const path = normalizePath(folder.trim());
  if (path === "" || path === "/") return "Enter a folder for the new storage.";
  if (
    /^[a-z]:/i.test(path) ||
    path.split("/").some((segment) => segment === "." || segment === "..")
  ) {
    return "Enter a folder path inside this vault.";
  }
  if (foldersOverlap(path, source.configDir)) {
    return `Choose a folder outside "${source.configDir}".`;
  }
  if (
    source.mode === "vault-shards" &&
    foldersOverlap(path, source.storageFolder)
  ) {
    return `Choose a folder that does not overlap the current storage folder "${source.storageFolder}".`;
  }
  return null;
}

export function toMigrationDestination(folder: string): V2MigrationDestination {
  const metadataFolder = normalizePath(folder.trim());
  return {
    metadataFolder,
    storageFolder: normalizePath(`${metadataFolder}/feeds`),
  };
}

/** Ignores case: Windows, macOS and Android can treat both as one folder. */
function foldersOverlap(left: string, right: string): boolean {
  const a = `${normalizePath(left).toLowerCase()}/`;
  const b = `${normalizePath(right).toLowerCase()}/`;
  return a.startsWith(b) || b.startsWith(a);
}
