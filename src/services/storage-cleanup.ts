/**
 * Moves possible orphan shards, and the old `.rss-dashboard-data` leftovers,
 * to the trash (#319, ADR 0057). It only ever offers what the storage health
 * check calls a possible orphan, never "other unrecognized files", re-runs the
 * check before moving anything, and re-checks each file just before moving it.
 */
import type { App } from "obsidian";
import type { RssDashboardSettings } from "../types/types";
import { getFeedShardPath, normalizeFolderPath } from "./feed-storage-shard";
import {
  DEFAULT_FEED_STORAGE_FOLDER,
  DEFAULT_METADATA_FOLDER,
  resolveFeedStorageFolder,
  resolveMetadataFolder,
} from "./storage-defaults";
import {
  GENERATED_FEED_ID,
  type StorageHealthResult,
} from "./storage-health-check";

/** A file changed this recently may still be syncing in from another device. */
export const ORPHAN_MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const LEGACY_DATA_FOLDER = DEFAULT_METADATA_FOLDER;
const LEGACY_FEEDS_FOLDER = DEFAULT_FEED_STORAGE_FOLDER;
const LEGACY_FILES = new Set([
  `${LEGACY_DATA_FOLDER}/data.json`,
  `${LEGACY_DATA_FOLDER}/user-state.json`,
]);

export interface CleanupSource {
  adapter: Pick<
    App["vault"]["adapter"],
    "exists" | "stat" | "list" | "rmdir" | "trashSystem" | "trashLocal"
  >;
  /** The full storage health check, including its settle delay. */
  checkHealth(): Promise<StorageHealthResult>;
  /** Read on each use, so a settings change after the report is seen. */
  getSettings(): Pick<
    RssDashboardSettings,
    "storageFolder" | "metadataStorageFolder" | "feeds"
  >;
  /** Why cleanup must not run now (refresh, import, migration, repair). */
  getBlockReason(): string | null;
  now?(): number;
}

export interface CleanupFile {
  path: string;
  size: number;
  mtime: number;
}

export interface CleanupPlan {
  kind: "orphans" | "legacy";
  folder: string;
  files: CleanupFile[];
  /** Recently modified, or with no readable age: left alone. */
  skipped: string[];
  totalSize: number;
  matchedCount: number;
  outnumbersMatched: boolean;
}

export type CleanupPlanResult =
  { kind: "plan"; plan: CleanupPlan } | { kind: "blocked"; reason: string };

export type CleanupOutcome =
  | {
      kind: "done";
      moved: string[];
      failed: Array<{ path: string; reason: string }>;
      /** Dropped by a re-check: matched, changed, or no longer an orphan. */
      skipped: string[];
      removedFolders: string[];
    }
  | { kind: "blocked"; reason: string };

type Adapter = CleanupSource["adapter"];

const EMPTY_FEED_LIST =
  "The feed list is empty, so every shard would look like an orphan. Cleanup is blocked.";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normalizedLower(path: string): string {
  return normalizeFolderPath(path).toLowerCase();
}

/**
 * An empty setting is not an unused one: an empty feed storage folder defaults
 * to `.rss-dashboard-data/feeds`, and an empty Metadata location keeps the
 * live `user-state.json` in `.rss-dashboard-data`.
 */
function usesLegacyFolder(
  settings: ReturnType<CleanupSource["getSettings"]>,
): boolean {
  const legacy = LEGACY_DATA_FOLDER.toLowerCase();
  return [
    resolveFeedStorageFolder(settings.storageFolder),
    resolveMetadataFolder(settings.metadataStorageFolder),
  ].some((folder) => {
    const value = normalizedLower(folder);
    return value === legacy || value.startsWith(`${legacy}/`);
  });
}

function matchedPaths(source: CleanupSource): Set<string> {
  const settings = source.getSettings();
  const paths = new Set<string>();
  for (const feed of settings.feeds) {
    if (feed.feedId) {
      paths.add(getFeedShardPath(settings.storageFolder, feed.feedId));
    }
  }
  return paths;
}

async function measure(
  source: CleanupSource,
  paths: string[],
): Promise<{ files: CleanupFile[]; skipped: string[] }> {
  const now = (source.now ?? Date.now)();
  const files: CleanupFile[] = [];
  const skipped: string[] = [];
  for (const path of paths) {
    const stat = await statOrNull(source.adapter, path);
    if (stat && isOldEnough(stat.mtime, now)) {
      files.push({ path, size: stat.size, mtime: stat.mtime });
    } else {
      skipped.push(path);
    }
  }
  return { files, skipped };
}

function isOldEnough(mtime: number, now: number): boolean {
  return (
    Number.isFinite(mtime) && mtime > 0 && now - mtime >= ORPHAN_MIN_AGE_MS
  );
}

async function statOrNull(
  adapter: Adapter,
  path: string,
): Promise<{ mtime: number; size: number } | null> {
  try {
    const stat = await adapter.stat(path);
    return stat && stat.type === "file"
      ? { mtime: stat.mtime, size: stat.size }
      : null;
  } catch {
    return null;
  }
}

function toPlan(
  kind: CleanupPlan["kind"],
  folder: string,
  measured: { files: CleanupFile[]; skipped: string[] },
  matchedCount: number,
): CleanupPlan {
  return {
    kind,
    folder,
    files: measured.files,
    skipped: measured.skipped,
    totalSize: measured.files.reduce((sum, file) => sum + file.size, 0),
    matchedCount,
    outnumbersMatched:
      kind === "orphans" &&
      measured.files.length + measured.skipped.length > matchedCount,
  };
}

export async function planOrphanCleanup(
  source: CleanupSource,
): Promise<CleanupPlanResult> {
  const busy = source.getBlockReason();
  if (busy) return { kind: "blocked", reason: busy };
  if (source.getSettings().feeds.length === 0) {
    return { kind: "blocked", reason: EMPTY_FEED_LIST };
  }
  const health = await source.checkHealth();
  if (health.kind === "unavailable") {
    return { kind: "blocked", reason: health.reason };
  }
  const measured = await measure(source, health.orphans);
  return {
    kind: "plan",
    plan: toPlan("orphans", health.folder, measured, health.matched.length),
  };
}

async function trashFile(adapter: Adapter, path: string): Promise<void> {
  // Always a trash folder, whatever the "Deleted files" preference says.
  let trashed = false;
  try {
    trashed = await adapter.trashSystem(path);
  } catch {
    // An untested platform may throw instead of returning false.
  }
  if (!trashed) await adapter.trashLocal(path);
}

/**
 * Moves each planned file after re-checking it. `stillOffered` is the
 * caller's own test that the file is still something cleanup may move.
 */
async function moveFiles(
  source: CleanupSource,
  files: CleanupFile[],
  stillOffered: (path: string) => boolean,
): Promise<Extract<CleanupOutcome, { kind: "done" }>> {
  const outcome: Extract<CleanupOutcome, { kind: "done" }> = {
    kind: "done",
    moved: [],
    failed: [],
    skipped: [],
    removedFolders: [],
  };
  const now = (source.now ?? Date.now)();
  for (const file of files) {
    if (source.getBlockReason() || !stillOffered(file.path)) {
      outcome.skipped.push(file.path);
      continue;
    }
    const stat = await statOrNull(source.adapter, file.path);
    if (
      !stat ||
      stat.mtime !== file.mtime ||
      stat.size !== file.size ||
      !isOldEnough(stat.mtime, now)
    ) {
      outcome.skipped.push(file.path);
      continue;
    }
    try {
      await trashFile(source.adapter, file.path);
      outcome.moved.push(file.path);
    } catch (error) {
      outcome.failed.push({ path: file.path, reason: errorMessage(error) });
    }
  }
  return outcome;
}

export async function runOrphanCleanup(
  source: CleanupSource,
  plan: CleanupPlan,
): Promise<CleanupOutcome> {
  const busy = source.getBlockReason();
  if (busy) return { kind: "blocked", reason: busy };
  if (source.getSettings().feeds.length === 0) {
    return { kind: "blocked", reason: EMPTY_FEED_LIST };
  }
  const health = await source.checkHealth();
  if (health.kind === "unavailable") {
    return { kind: "blocked", reason: health.reason };
  }
  const orphans = new Set(health.orphans);
  return moveFiles(
    source,
    plan.files,
    (path) => orphans.has(path) && !matchedPaths(source).has(path),
  );
}

async function listFolder(
  adapter: Adapter,
  folder: string,
): Promise<{ files: string[]; folders: string[] } | null> {
  try {
    if (!(await adapter.exists(folder))) return null;
    return await adapter.list(folder);
  } catch {
    return null;
  }
}

function legacyCandidate(path: string): boolean {
  if (LEGACY_FILES.has(path)) return true;
  const slash = path.lastIndexOf("/");
  return (
    path.slice(0, slash) === LEGACY_FEEDS_FOLDER &&
    GENERATED_FEED_ID.test(path.slice(slash + 1))
  );
}

export async function planLegacyCleanup(
  source: CleanupSource,
): Promise<CleanupPlanResult> {
  const busy = source.getBlockReason();
  if (busy) return { kind: "blocked", reason: busy };
  if (usesLegacyFolder(source.getSettings())) {
    return {
      kind: "blocked",
      reason: `${LEGACY_DATA_FOLDER} is in use by a storage setting.`,
    };
  }
  const root = await listFolder(source.adapter, LEGACY_DATA_FOLDER);
  const feeds = await listFolder(source.adapter, LEGACY_FEEDS_FOLDER);
  const paths = [...(root?.files ?? []), ...(feeds?.files ?? [])]
    .filter(legacyCandidate)
    .sort();
  return {
    kind: "plan",
    plan: toPlan("legacy", LEGACY_DATA_FOLDER, await measure(source, paths), 0),
  };
}

/** Removes `folder` only when nothing is left in it. */
async function removeIfEmpty(
  adapter: Adapter,
  folder: string,
): Promise<boolean> {
  const listing = await listFolder(adapter, folder);
  if (!listing || listing.files.length > 0 || listing.folders.length > 0) {
    return false;
  }
  try {
    await adapter.rmdir(folder, false);
    return true;
  } catch {
    return false;
  }
}

export async function runLegacyCleanup(
  source: CleanupSource,
  plan: CleanupPlan,
): Promise<CleanupOutcome> {
  const busy = source.getBlockReason();
  if (busy) return { kind: "blocked", reason: busy };
  if (usesLegacyFolder(source.getSettings())) {
    return {
      kind: "blocked",
      reason: `${LEGACY_DATA_FOLDER} is in use by a storage setting.`,
    };
  }
  const outcome = await moveFiles(
    source,
    plan.files,
    (path) => legacyCandidate(path) && !usesLegacyFolder(source.getSettings()),
  );
  for (const folder of [LEGACY_FEEDS_FOLDER, LEGACY_DATA_FOLDER]) {
    if (await removeIfEmpty(source.adapter, folder)) {
      outcome.removedFolders.push(folder);
    }
  }
  return outcome;
}
