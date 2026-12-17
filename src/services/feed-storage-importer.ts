import type { FeedItem, RssDashboardSettings } from "../types/types";
import {
  dropInvalidShardItems,
  normalizeFolderPath,
} from "./feed-storage-shard";

/**
 * A feed-storage mode the 3.0 cutoff makes read-only. The frozen importer
 * migrates exactly these two modes to Shard storage v2 and nothing else.
 */
export type DeprecatedStorageMode = "legacy-json" | "vault-shards";

/**
 * The captured source vault, frozen at migration start. It carries the state
 * the importer needs and no live references, so staging can run without
 * mutating the source.
 */
export interface DeprecatedVaultSnapshot {
  mode: DeprecatedStorageMode;
  /** Hydrated settings: every feed carries its articles and article state. */
  settings: RssDashboardSettings;
  /**
   * Exact plugin `data.json` bytes, when activation will replace that file
   * with the v2 bootstrap pointer. Null when no startup record is replaced.
   */
  pluginDataJson: string | null;
  /**
   * The readable v1 shard JSON per feedId. A feed whose shard could not be
   * read is absent from this map. Empty for legacy-json, which keeps its
   * articles inside `settings.feeds`.
   */
  shardJsonByFeedId: ReadonlyMap<string, string>;
}

/** The separate destination the complete v2 dataset is staged into. */
export interface V2MigrationDestination {
  metadataFolder: string;
  storageFolder: string;
}

/** Writes and verifies the complete v2 dataset into the destination. */
export interface V2MigrationWriter {
  write(
    destinationSettings: RssDashboardSettings,
    migrationFingerprint: string,
  ): Promise<void>;
  verify(
    destinationSettings: RssDashboardSettings,
    migrationFingerprint: string,
  ): Promise<void>;
  complete(
    destinationSettings: RssDashboardSettings,
    migrationFingerprint: string,
  ): Promise<void>;
}

/** The plugin `data.json` startup record, read, preserved, and replaced. */
export interface StartupRecordWriter {
  preserveBackup(content: string): Promise<void>;
  write(content: string): Promise<void>;
}

/** Migration stopped because required source data is missing or unreadable. */
export class MigrationBlockedError extends Error {
  constructor(readonly affectedFeedTitles: string[]) {
    super(
      affectedFeedTitles.length === 0
        ? "Migration is blocked: required source data is missing or unreadable."
        : `Migration is blocked: ${affectedFeedTitles.join(", ")}.`,
    );
    this.name = "MigrationBlockedError";
  }
}

/**
 * Migrates a deprecated vault to Shard storage v2 through a staged, verified
 * destination. The source startup record is switched only after the
 * destination is complete, so an interruption before activation leaves the
 * original vault readable and retryable.
 */
export async function migrateDeprecatedVaultToV2(
  snapshot: DeprecatedVaultSnapshot,
  destination: V2MigrationDestination,
  writer: V2MigrationWriter,
  startup: StartupRecordWriter,
): Promise<RssDashboardSettings> {
  const capturedShardItems = captureShardItems(snapshot);
  const affectedFeedTitles = collectUnreadableFeedTitles(
    snapshot,
    capturedShardItems,
  );
  if (affectedFeedTitles.length > 0) {
    throw new MigrationBlockedError(affectedFeedTitles);
  }

  assertDestinationDoesNotOverlapSource(snapshot, destination);

  const destinationSettings = buildDestinationSettings(
    snapshot,
    destination,
    capturedShardItems,
  );
  const migrationFingerprint = await fingerprintMigration(
    snapshot,
    destination,
  );

  // Stage and verify the complete v2 dataset before touching the source.
  await writer.write(destinationSettings, migrationFingerprint);
  await writer.verify(destinationSettings, migrationFingerprint);

  // Activation replaces the plugin data.json with the bootstrap pointer. When
  // that file also held source data (legacy JSON), keep an exact recoverable
  // copy first.
  if (snapshot.pluginDataJson !== null) {
    await startup.preserveBackup(snapshot.pluginDataJson);
  }
  await startup.write(bootstrapPointer(destination.metadataFolder));
  await writer.complete(destinationSettings, migrationFingerprint);

  return destinationSettings;
}

async function fingerprintMigration(
  snapshot: DeprecatedVaultSnapshot,
  destination: V2MigrationDestination,
): Promise<string> {
  const shardEntries = [...snapshot.shardJsonByFeedId.entries()].sort(
    ([left], [right]) => (left < right ? -1 : left > right ? 1 : 0),
  );
  const payload = stableJson({
    version: 1,
    snapshot: {
      mode: snapshot.mode,
      sourceStorageFolder: normalizeFolderPath(snapshot.settings.storageFolder),
      pluginDataJson: snapshot.pluginDataJson,
      shardEntries,
    },
    destination: {
      metadataFolder: normalizeFolderPath(destination.metadataFolder),
      storageFolder: normalizeFolderPath(destination.storageFolder),
    },
  });
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(payload),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(",")}]`;
  }

  const record = value as Record<string, unknown>;
  const entries = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`);
  return `{${entries.join(",")}}`;
}

function collectUnreadableFeedTitles(
  snapshot: DeprecatedVaultSnapshot,
  capturedShardItems: ReadonlyMap<string, FeedItem[]>,
): string[] {
  if (snapshot.mode !== "vault-shards") return [];

  const titles: string[] = [];
  for (const feed of snapshot.settings.feeds) {
    if (!feed.feedId) continue;
    // An explicitly read shard — even an empty one — is present in the map and
    // therefore valid. Only a shard that could not be read blocks migration.
    if (!capturedShardItems.has(feed.feedId)) {
      titles.push(feed.title);
    }
  }
  return titles;
}

function captureShardItems(
  snapshot: DeprecatedVaultSnapshot,
): Map<string, FeedItem[]> {
  const itemsByFeedId = new Map<string, FeedItem[]>();
  if (snapshot.mode !== "vault-shards") return itemsByFeedId;

  for (const feed of snapshot.settings.feeds) {
    if (!feed.feedId) continue;
    const content = snapshot.shardJsonByFeedId.get(feed.feedId);
    if (content === undefined) continue;

    try {
      const parsed = JSON.parse(content) as {
        feedId?: unknown;
        items?: unknown[];
      };
      if (parsed.feedId !== feed.feedId || !Array.isArray(parsed.items)) {
        continue;
      }
      const items = dropInvalidShardItems(parsed.items);
      if (items.length !== parsed.items.length) continue;
      itemsByFeedId.set(feed.feedId, items);
    } catch {
      // The importer treats a missing or invalid captured shard as unreadable.
    }
  }

  return itemsByFeedId;
}

function assertDestinationDoesNotOverlapSource(
  snapshot: DeprecatedVaultSnapshot,
  destination: V2MigrationDestination,
): void {
  if (snapshot.mode !== "vault-shards") return;

  const sourceFolder = normalizeFolderPath(snapshot.settings.storageFolder);
  const targetFolders = [
    normalizeFolderPath(destination.metadataFolder),
    normalizeFolderPath(destination.storageFolder),
  ];
  if (
    targetFolders.some(
      (targetFolder) =>
        sourceFolder === targetFolder ||
        sourceFolder.startsWith(`${targetFolder}/`) ||
        targetFolder.startsWith(`${sourceFolder}/`),
    )
  ) {
    throw new Error(
      `Migration destination overlaps the v1 shard folder "${sourceFolder}".`,
    );
  }
}

function buildDestinationSettings(
  snapshot: DeprecatedVaultSnapshot,
  destination: V2MigrationDestination,
  capturedShardItems: ReadonlyMap<string, FeedItem[]>,
): RssDashboardSettings {
  return {
    ...snapshot.settings,
    feeds:
      snapshot.mode === "vault-shards"
        ? snapshot.settings.feeds.map((feed) => ({
            ...feed,
            items: feed.feedId
              ? (capturedShardItems.get(feed.feedId) ?? [])
              : feed.items,
          }))
        : snapshot.settings.feeds,
    storageMode: "vault-shards-v2",
    storageFolder: normalizeFolderPath(destination.storageFolder),
    metadataStorageMode: "vault-location",
    metadataStorageFolder: normalizeFolderPath(destination.metadataFolder),
    metadataStorageSchemaVersion: 2,
  };
}

function bootstrapPointer(metadataFolder: string): string {
  return (
    JSON.stringify(
      {
        metadataStorageMode: "vault-location",
        metadataStorageFolder: normalizeFolderPath(metadataFolder),
        metadataStorageSchemaVersion: 2,
      },
      null,
      2,
    ) + "\n"
  );
}
