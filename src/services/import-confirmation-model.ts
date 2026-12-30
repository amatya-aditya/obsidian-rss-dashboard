/**
 * Import confirmation model (issue #377): a plain summary of what a
 * Replacing or Overwriting import would change, built before anything is
 * written so the user can cancel.
 */

import { normalizeAutoBackupSettings } from "../utils/auto-backup-settings";
import { DELETED_ARTICLES_KEY } from "./deleted-articles";
import { FEED_REMOVALS_KEY } from "./feed-removals";
import { PLAYBACK_QUEUE_KEY } from "./playback-queue";
import { resolveBackupFolder } from "./storage-defaults";

/** Replacing imports discard the feed data; Overwriting imports set preferences. */
export type ImportKind = "replacing" | "overwriting";

export type ImportBundleType =
  | "portable-data-bundle"
  | "feed-bundle"
  | "settings-bundle"
  | "user-preferences"
  | "legacy-data-json";

/** Feed data a Replacing import discards or brings in. */
export interface FeedDataCounts {
  feeds: number;
  articles: number;
  starred: number;
  folders: number;
  tags: number;
}

/** A retention or auto-backup preference the import changes. */
export interface HighImpactChange {
  label: string;
  before: string;
  after: string;
}

export interface PreferenceChanges {
  /** Preferences in the file whose value differs from the current one. */
  changedCount: number;
  highImpactChanges: HighImpactChange[];
}

export interface StorageLocation {
  mode: string;
  folder: string;
}

export interface StorageLocationMove {
  before: StorageLocation;
  after: StorageLocation;
}

/**
 * Where feed shards and data.json would be read from after the import. Both
 * settings sync to every device, so a change here moves every device.
 */
export interface StorageLocationChange {
  feedStorage: StorageLocationMove | null;
  metadataStorage: StorageLocationMove | null;
}

export interface ImportConfirmation {
  kind: ImportKind;
  bundleType: ImportBundleType;
  fileName: string;
  /** Current and incoming feed data; null for an Overwriting import. */
  feedData: { current: FeedDataCounts; incoming: FeedDataCounts } | null;
  /** Feeds whose articles this device has not loaded, so are not counted. */
  unloadedFeedCount: number;
  /** Null when the import carries no preferences. */
  preferences: PreferenceChanges | null;
  storageLocationChange: StorageLocationChange | null;
  /** Feed titles omitted by a read-only export, if this file is incomplete. */
  incompleteSourceFeedTitles?: string[];
}

export type ImportDecision = "confirm" | "cancel";

/** Whether a file import was written or the user backed out before any write. */
export type ImportResult = "committed" | "canceled";

/**
 * A confirmed import whose data could not be saved. The message is the whole
 * notice text, unlike the reason a file was rejected.
 */
export class ImportSaveError extends Error {
  private constructor(message: string) {
    super(message);
    this.name = "ImportSaveError";
  }

  /** Nothing was written, or the previous data is fully back. */
  static nothingChanged(): ImportSaveError {
    return new ImportSaveError(
      "Import failed: your data could not be saved. Nothing was changed.",
    );
  }

  /** Part of the import was written and could not be undone. */
  static notRestored(): ImportSaveError {
    return new ImportSaveError(
      "Import failed, and your previous data could not be fully restored. Restart Obsidian and check your feeds.",
    );
  }
}

/** The notice for a failed import; `rejectedPrefix` leads a rejected file's reason. */
export function importFailureNotice(
  error: unknown,
  rejectedPrefix = "Import failed",
): string {
  if (error instanceof ImportSaveError) return error.message;
  return `${rejectedPrefix}: ${error instanceof Error ? error.message : "invalid file"}`;
}

interface CountableFeed {
  items?: ReadonlyArray<{ starred?: boolean }>;
}

export function countFeedData(
  feeds: ReadonlyArray<CountableFeed>,
  folders: ReadonlyArray<unknown>,
  tags: ReadonlyArray<unknown>,
): FeedDataCounts {
  let articles = 0;
  let starred = 0;
  for (const feed of feeds) {
    for (const item of feed.items ?? []) {
      articles += 1;
      if (item.starred) starred += 1;
    }
  }
  return {
    feeds: feeds.length,
    articles,
    starred,
    folders: folders.length,
    tags: tags.length,
  };
}

interface BundleFeedData {
  feeds: ReadonlyArray<{ feedId?: string }>;
  shards: ReadonlyArray<{ feedId: string; items: CountableFeed["items"] }>;
}

/**
 * The articles a bundle import would load: each feed takes the items of the
 * shard with its feedId, as the import itself does.
 */
export function feedsWithBundleItems(bundle: BundleFeedData): CountableFeed[] {
  const itemsByFeedId = new Map(
    bundle.shards.map((shard) => [shard.feedId, shard.items]),
  );
  return bundle.feeds.map((feed) => ({
    items: (feed.feedId ? itemsByFeedId.get(feed.feedId) : undefined) ?? [],
  }));
}

/** Feed data keys, which a preferences comparison leaves out. */
const FEED_DATA_KEYS = new Set([
  "feeds",
  "folders",
  "availableTags",
  PLAYBACK_QUEUE_KEY,
  DELETED_ARTICLES_KEY,
]);

/** Written into data.json for sync between devices; not preferences. */
const SYNC_BOOKKEEPING_KEYS = new Set([
  "_syncNonce",
  "_syncPad",
  FEED_REMOVALS_KEY,
]);

/** Settings that no import applies. */
const NEVER_IMPORTED_KEYS = new Set(["freshRssTwoWay"]);

/**
 * Compares each preference the file carries with the current value. Keys
 * the file omits are kept on import, so they never count as a change.
 */
export function comparePreferences(
  current: Readonly<Record<string, unknown>>,
  incoming: Readonly<Record<string, unknown>>,
): PreferenceChanges {
  let changedCount = 0;
  for (const [key, value] of Object.entries(incoming)) {
    if (
      FEED_DATA_KEYS.has(key) ||
      SYNC_BOOKKEEPING_KEYS.has(key) ||
      NEVER_IMPORTED_KEYS.has(key)
    ) {
      continue;
    }
    if (!isSameValue(current[key], value)) changedCount += 1;
  }
  return {
    changedCount,
    highImpactChanges: highImpactChanges(current, incoming),
  };
}

type Formatter = (value: unknown) => string;

const formatNumber: Formatter = (value) => String(value);
const formatToggle: Formatter = (value) => (value ? "On" : "Off");
const formatDays: Formatter = (value) =>
  typeof value === "number" && value > 0 ? `${value} days` : "Off";

/** Retention preferences, labelled as on the General settings page. */
const RETENTION_PREFERENCES: ReadonlyArray<[string, string, Formatter]> = [
  ["maxItems", "Max item limit", formatNumber],
  ["defaultAutoDeleteDuration", "Default auto delete duration", formatDays],
  ["protectStarred", "Protect starred articles", formatToggle],
  ["protectSaved", "Protect saved articles", formatToggle],
  ["protectTagged", "Protect tagged articles", formatToggle],
  ["protectUnread", "Protect unread articles", formatToggle],
  [
    "useFirstSeenDateFallback",
    "Use first-seen date for undated items",
    formatToggle,
  ],
];

/** Auto-backup toggles, labelled as on the Import/Export settings page. */
const AUTO_BACKUP_PREFERENCES = [
  ["feedList", "Back up feed list"],
  ["fullBackup", "Back up everything"],
] as const;

function highImpactChanges(
  current: Readonly<Record<string, unknown>>,
  incoming: Readonly<Record<string, unknown>>,
): HighImpactChange[] {
  const changes: HighImpactChange[] = [];
  for (const [key, label, format] of RETENTION_PREFERENCES) {
    if (!(key in incoming) || isSameValue(current[key], incoming[key]))
      continue;
    changes.push({
      label,
      before: format(current[key]),
      after: format(incoming[key]),
    });
  }

  if ("autoBackup" in incoming) {
    // Normalized, so a file from before #2029 shows what its choices become.
    const currentBackup = normalizeAutoBackupSettings(current.autoBackup);
    const incomingBackup = normalizeAutoBackupSettings(incoming.autoBackup);
    for (const [key, label] of AUTO_BACKUP_PREFERENCES) {
      if (currentBackup[key] === incomingBackup[key]) continue;
      changes.push({
        label,
        before: formatToggle(currentBackup[key]),
        after: formatToggle(incomingBackup[key]),
      });
    }
    const before = resolveBackupFolder(currentBackup.folder);
    const after = resolveBackupFolder(incomingBackup.folder);
    if (before !== after) {
      changes.push({ label: "Backup folder", before, after });
    }
  }
  return changes;
}

/**
 * Compares where feed shards and data.json live now with where the import
 * would put them. Pass storage folders already normalized. A folder counts
 * only where its mode uses one: shard storage, or a vault data.json location.
 */
export function compareStorageLocation(
  current: Readonly<Record<string, unknown>>,
  incoming: Readonly<Record<string, unknown>>,
): StorageLocationChange | null {
  const feedStorage = moveOf(
    current,
    incoming,
    "storageMode",
    "storageFolder",
    (mode) => mode !== "legacy-json",
  );
  const metadataStorage = moveOf(
    current,
    incoming,
    "metadataStorageMode",
    "metadataStorageFolder",
    (mode) => mode === "vault-location",
  );
  return feedStorage || metadataStorage
    ? { feedStorage, metadataStorage }
    : null;
}

function moveOf(
  current: Readonly<Record<string, unknown>>,
  incoming: Readonly<Record<string, unknown>>,
  modeKey: string,
  folderKey: string,
  usesFolder: (mode: string) => boolean,
): StorageLocationMove | null {
  const before: StorageLocation = {
    mode: String(current[modeKey]),
    folder: String(current[folderKey]),
  };
  const after: StorageLocation = {
    mode: String(incoming[modeKey] ?? current[modeKey]),
    folder: String(incoming[folderKey] ?? current[folderKey]),
  };
  const moved =
    before.mode !== after.mode ||
    (usesFolder(after.mode) && before.folder !== after.folder);
  return moved ? { before, after } : null;
}

function isSameValue(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

/** JSON with object keys sorted, so key order never reads as a change. */
function canonicalJson(value: unknown): string {
  return (
    JSON.stringify(value, (_key, nested: unknown) => {
      if (!nested || typeof nested !== "object" || Array.isArray(nested)) {
        return nested;
      }
      return Object.fromEntries(
        Object.entries(nested as Record<string, unknown>).sort(([a], [b]) =>
          a < b ? -1 : a > b ? 1 : 0,
        ),
      );
    }) ?? "undefined"
  );
}
