import { normalizePath } from "obsidian";
import type {
  DeprecatedStorageMode,
  V2MigrationDestination,
} from "./feed-storage-importer";
import { isHiddenFromSync, normalizeFolderPath } from "./feed-storage-shard";

const HIDDEN_MIGRATION_FOLDER = ".rss-dashboard-data-v2";
/** ADR 0053's recommended folder, then one for a vault already using it. */
const VISIBLE_MIGRATION_FOLDER = "RSS Dashboard/Feed storage";
const VISIBLE_MIGRATION_FALLBACK = "RSS Dashboard v2/Feed storage";

/** What a destination is chosen from and checked against. */
export interface MigrationSource {
  mode: DeprecatedStorageMode;
  storageFolder: string;
  /** Holds `user-state.json`, and the settings of a vault-location vault. */
  metadataFolder: string;
  configDir: string;
}

/** The adapter calls that find a folder's existing spelling. */
export interface FolderLookup {
  exists(path: string): Promise<boolean>;
  list(path: string): Promise<{ folders: string[] }>;
}

export function visibleMigrationFolder(source: MigrationSource): string {
  return migrationFolderProblem(VISIBLE_MIGRATION_FOLDER, source) === null
    ? VISIBLE_MIGRATION_FOLDER
    : VISIBLE_MIGRATION_FALLBACK;
}

/** A vault in hidden storage is offered another hidden folder (ADR 0053). */
export function defaultMigrationFolder(source: MigrationSource): string {
  return isHiddenFromSync(source.storageFolder)
    ? HIDDEN_MIGRATION_FOLDER
    : visibleMigrationFolder(source);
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
  const sourceFolders =
    source.mode === "vault-shards"
      ? [source.storageFolder, source.metadataFolder]
      : [source.metadataFolder];
  const overlapped = sourceFolders.find((used) => foldersOverlap(path, used));
  if (overlapped !== undefined) {
    return `Choose a folder that does not overlap the current storage folder "${normalizeFolderPath(overlapped)}".`;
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

/**
 * Spells the path as the disk does. Where case is ignored, writing to
 * "rss dashboard" lands in an existing "RSS Dashboard", and a saved path in
 * the typed case would not be found by a synced device that is case-sensitive.
 */
export async function matchExistingFolderCase(
  folder: string,
  lookup: FolderLookup,
): Promise<string> {
  const segments = normalizePath(folder.trim()).split("/");
  let resolved = "";
  for (const [index, segment] of segments.entries()) {
    const typed = resolved ? `${resolved}/${segment}` : segment;
    if (!(await lookup.exists(typed))) {
      return [resolved, ...segments.slice(index)].filter(Boolean).join("/");
    }
    const { folders } = await lookup.list(resolved || "/");
    const siblings = folders.map((path) => normalizePath(path));
    resolved = siblings.includes(typed)
      ? typed
      : (siblings.find((path) => path.toLowerCase() === typed.toLowerCase()) ??
        typed);
  }
  return resolved;
}

/** Ignores case: Windows, macOS and Android can treat both as one folder. */
function foldersOverlap(left: string, right: string): boolean {
  const a = `${normalizeFolderPath(left).toLowerCase()}/`;
  const b = `${normalizeFolderPath(right).toLowerCase()}/`;
  return a.startsWith(b) || b.startsWith(a);
}
