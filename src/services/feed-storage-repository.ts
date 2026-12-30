import { App, TFolder } from "obsidian";
import type {
  Feed,
  FeedBundle,
  FeedItem,
  ArticleUserState,
  FeedItemsShard,
  PortableDataBundle,
  PersistedFeedConfig,
  PersistedRssDashboardSettings,
  RssDashboardSettings,
  SettingsBundle,
  UserStateFile,
  FeedShardHealth,
} from "../types/types";
import type { KnownFeeds } from "./feed-removals";
import { OwnWriteRecord } from "./own-write-record";
import { ShardBaselines } from "./shard-baselines";
import {
  SHARD_VERSION,
  cloneJson,
  comparableSnapshotJson,
  withSyncNonce,
} from "./storage-json";
import {
  parseFeedBundle,
  parsePortableDataBundle,
  parseSettingsBundle,
} from "./storage-bundle-parsers";
import {
  UserStateStore,
  type UserStateRecovery,
  type UserStateRestoreSource,
} from "./user-state-store";
import type { UserStateJournalChange } from "./user-state-journal";
import { resolveDevicePluginPath } from "../utils/plugin-folder";
import { mergeImportedSettingsGroups } from "../utils/settings-group-merge";
import { isDeprecatedStorageMode } from "../utils/storage-deprecation-prompt";
import { normalizeUrlForComparison } from "../utils/url-utils";
import {
  createComparableFeedShardJson,
  createFeedShard,
  dropInvalidShardItems,
  getFeedShardPath,
  V2_MIGRATION_MARKER,
  isHiddenFromSync,
  normalizeFolderPath,
} from "./feed-storage-shard";
import {
  createLoadedShardBaseline,
  hydrateFeedStorage,
  persistFeedStorage,
  StorageWriteBlockedError,
  type FeedStorageHydrationResult,
  type FeedStoragePersistResult,
  type FeedStorageRunnerHost,
  type FeedStorageRunnerState,
  type LoadedShard,
  type PersistSettingsOptions,
} from "./feed-storage-runner";
import { mergeDeletedArticles } from "./deleted-articles";
import { replaceQueue } from "./playback-queue";

export { normalizeFolderPath, isHiddenFromSync };
export type { PersistSettingsOptions };

export type StorageImportTarget = Pick<
  RssDashboardSettings,
  | "storageMode"
  | "storageFolder"
  | "metadataStorageMode"
  | "metadataStorageFolder"
>;

/**
 * The storage fields a legacy data.json import never changes: the vault's own
 * mode and locations, and the schema version that belongs to them.
 */
export function keptStorageFields(
  settings: RssDashboardSettings,
): StorageImportTarget &
  Pick<RssDashboardSettings, "metadataStorageSchemaVersion"> {
  return {
    ...currentStorageTarget(settings),
    metadataStorageSchemaVersion: settings.metadataStorageSchemaVersion,
  };
}

function currentStorageTarget(
  current: StorageImportTarget,
): StorageImportTarget {
  return {
    storageMode: current.storageMode,
    storageFolder: normalizeFolderPath(current.storageFolder ?? ""),
    metadataStorageMode: current.metadataStorageMode,
    metadataStorageFolder: normalizeFolderPath(
      current.metadataStorageFolder ?? "",
    ),
  };
}

/** This device's plugin folder and the plugin id its path names. */
export interface DevicePlugin {
  pluginDir: string;
  pluginId: string;
}

/** Resolve bundle storage fields against the receiving vault's active target. */
export function resolveStorageImportTarget(
  current: StorageImportTarget,
  incoming: Partial<StorageImportTarget>,
  device?: DevicePlugin,
): StorageImportTarget {
  const target = resolveImportedStorageFields(current, incoming);
  if (device === undefined) return target;
  // A bundle from another device names that device's config folder; its
  // plugin-folder paths mean this device's plugin folder (#2028).
  return {
    ...target,
    storageFolder: resolveDevicePluginPath(
      target.storageFolder,
      device.pluginDir,
      device.pluginId,
    ),
    metadataStorageFolder: resolveDevicePluginPath(
      target.metadataStorageFolder,
      device.pluginDir,
      device.pluginId,
    ),
  };
}

function resolveImportedStorageFields(
  current: StorageImportTarget,
  incoming: Partial<StorageImportTarget>,
): StorageImportTarget {
  const keepsV2StorageLocations =
    current.storageMode === "vault-shards-v2" &&
    incoming.storageMode !== undefined &&
    isDeprecatedStorageMode(incoming.storageMode);
  if (keepsV2StorageLocations) return currentStorageTarget(current);

  return {
    storageMode: incoming.storageMode ?? current.storageMode,
    storageFolder: normalizeFolderPath(
      incoming.storageFolder ?? current.storageFolder ?? "",
    ),
    metadataStorageMode:
      incoming.metadataStorageMode ?? current.metadataStorageMode,
    metadataStorageFolder: normalizeFolderPath(
      incoming.metadataStorageFolder ?? current.metadataStorageFolder ?? "",
    ),
  };
}

export interface FeedStorageStatus {
  mode: RssDashboardSettings["storageMode"];
  folder: string;
  shardCount: number;
  feedCount: number;
  migrationReady: boolean;
  lastRepairResult: string;
}

export interface FeedLocalStorageAddress {
  mode: RssDashboardSettings["storageMode"];
  address: string;
}

export interface RepairResult {
  /** Feeds left untouched because their shard is missing or unreadable and nothing is loaded to rebuild it from. */
  skippedFeedCount: number;
}

export interface RepairPreview {
  rewriteCount: number;
  skippedFeedTitles: string[];
  /** Feeds whose readable shard on disk holds more articles than repair would write. */
  shrinkingFeeds: {
    title: string;
    onDiskCount: number;
    afterRepairCount: number;
  }[];
}

export class MigrationDestinationConflictError extends Error {
  public readonly destinationPath: string;

  constructor(destinationPath: string) {
    super(
      `Migration destination "${destinationPath}" already contains data that is not owned by this migration. Existing files were left unchanged; move them or choose an empty destination before retrying.`,
    );
    this.name = "MigrationDestinationConflictError";
    this.destinationPath = destinationPath;
  }
}

interface V2MigrationMarker {
  version: 1;
  fingerprint: string;
  metadataFolder: string;
  storageFolder: string;
}

function migrationMarkerMatches(
  value: unknown,
  expected: V2MigrationMarker,
): value is V2MigrationMarker {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const marker = value as Partial<V2MigrationMarker>;
  return (
    marker.version === expected.version &&
    marker.fingerprint === expected.fingerprint &&
    marker.metadataFolder === expected.metadataFolder &&
    marker.storageFolder === expected.storageFolder
  );
}

function pathWithin(path: string, parent: string): boolean {
  return path === parent || path.startsWith(`${parent}/`);
}

function resolveListedPath(parent: string, child: string): string {
  const normalizedChild = child.replace(/\\/g, "/").replace(/^\/+/, "");
  return pathWithin(normalizedChild, parent)
    ? normalizedChild
    : `${parent}/${normalizedChild}`;
}

async function listFilesRecursively(
  adapter: App["vault"]["adapter"],
  folder: string,
  visited = new Set<string>(),
): Promise<string[]> {
  const normalizedFolder = normalizeFolderPath(folder);
  if (visited.has(normalizedFolder)) return [];
  visited.add(normalizedFolder);
  if (!(await adapter.exists(normalizedFolder))) return [];

  const { files, folders } = await adapter.list(normalizedFolder);
  const foundFiles = files.map((file) =>
    resolveListedPath(normalizedFolder, file),
  );
  for (const childFolder of folders) {
    foundFiles.push(
      ...(await listFilesRecursively(
        adapter,
        resolveListedPath(normalizedFolder, childFolder),
        visited,
      )),
    );
  }
  return foundFiles;
}

function expectedArticleState(item: FeedItem): ArticleUserState | null {
  const hasState = Boolean(
    item.read ||
    item.starred ||
    item.tags?.length ||
    item.autoTagExceptions?.length ||
    item.saved ||
    item.autoReadRuleIds?.length ||
    item.playbackProgress,
  );
  if (!hasState) return null;

  return {
    read: Boolean(item.read),
    starred: Boolean(item.starred),
    saved: Boolean(item.saved),
    ...(item.autoReadRuleIds
      ? { autoReadRuleIds: [...item.autoReadRuleIds] }
      : {}),
    ...(item.tags?.length ? { tags: cloneJson(item.tags) } : {}),
    ...(item.autoTagExceptions?.length
      ? { autoTagExceptions: [...item.autoTagExceptions] }
      : {}),
    ...(item.savedFilePath ? { savedFilePath: item.savedFilePath } : {}),
    ...(item.playbackProgress
      ? { playbackProgress: cloneJson(item.playbackProgress) }
      : {}),
  };
}

function createFeedId(): string {
  const randomUuid = window.crypto?.randomUUID?.();
  if (randomUuid) {
    return randomUuid;
  }

  return `feed-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function storageLog(_message: string, _details?: unknown): void {}

function storageError(
  _message: string,
  _error: unknown,
  _details?: unknown,
): void {}

/**
 * Copies a feed without reading its `items`, so persisting settings never
 * clones an article that the persisted form drops anyway.
 */
function withoutItems(feed: Feed): Feed {
  const config: Record<string, unknown> = {};
  for (const key of Object.keys(feed)) {
    if (key !== "items") {
      config[key] = (feed as unknown as Record<string, unknown>)[key];
    }
  }
  return config as unknown as Feed;
}

export class FeedStorageRepository {
  /**
   * Workflow state the hydrate/persist runner reads and writes through the
   * host. It stays on the repository and is passed by reference; the runner
   * never holds a copy, so reassigning a field here is safe.
   */
  private readonly state: FeedStorageRunnerState = {
    lastPersistedMetadataJson: null,
    knownFeeds: { feedIds: [], folders: new Map() },
    lastPersistedShardJsonByFeedId: new ShardBaselines(),
    ownWrites: new OwnWriteRecord(),
    removedFeedShardBaselines: new Map(),
    shardOperations: new Map(),
    shardFolderOperation: Promise.resolve(),
    lastStorageFolderPath: null,
    feedShardHealthById: new Map<string, FeedShardHealth>(),
    retainedMissingFeedIds: new Set<string>(),
    shardFolderHiddenFromSync: false,
    largeShardBytesByFeedId: new Map(),
    /**
     * Feed IDs whose shard was successfully read and structurally validated
     * in this plugin session, with the GUIDs present in that validated read.
     */
    hydratedShardGuidsByFeedId: new Map<string, Set<string>>(),
  };
  private lastRepairResult =
    "None since Obsidian started. Only needed when shard files are missing.";
  private userState: UserStateStore;
  private app: App;
  private readonly runnerHost: FeedStorageRunnerHost;
  private isPersistenceSuppressed: (() => boolean) | null = null;
  /** This device's plugin folder, set by the settings store. */
  private devicePlugin: DevicePlugin | null = null;

  constructor(
    app: App,
    options?: {
      writeWrapper?: <T>(
        target: { path: string; content: string },
        fn: () => Promise<T>,
      ) => Promise<T>;
      onFileRead?: (path: string, text: string) => void;
      onUserStateHealthChange?: () => void;
    },
  ) {
    this.app = app;
    this.userState = new UserStateStore(app, {
      writeWrapper: options?.writeWrapper,
      onFileRead: options?.onFileRead,
      onUserStateHealthChange: options?.onUserStateHealthChange,
      hydratedShardGuidsByFeedId: this.state.hydratedShardGuidsByFeedId,
    });
    this.runnerHost = {
      app: this.app,
      userState: this.userState,
      state: this.state,
      ensureFeedIds: (settings) => this.ensureFeedIds(settings),
      capturePersistedState: (settings, loadedShards) =>
        this.capturePersistedState(settings, loadedShards),
      hasNothingToRebuild: (feed) => this.hasNothingToRebuild(feed),
      removeShardFile: (shardPath) => this.removeShardFile(shardPath),
      removeFolderIfEmpty: (folderPath) => this.removeFolderIfEmpty(folderPath),
      pruneEmptyParentFolders: (folderPath) =>
        this.pruneEmptyParentFolders(folderPath),
      createPersistedSettings: (settings) =>
        this.createPersistedSettings(settings),
    };
  }

  public isUserStateUnreadable(): boolean {
    return this.userState.isUnreadable();
  }

  /** The choices for a `user-state.json` the load could not use, or null. */
  public getUserStateRecovery(): UserStateRecovery | null {
    return this.userState.getRecovery();
  }

  public restoreUserState(
    settings: RssDashboardSettings,
    source: UserStateRestoreSource,
  ): Promise<boolean> {
    return this.userState.restore(settings, source);
  }

  public hasUserStateArrivedAfterRestore(
    settings: RssDashboardSettings,
  ): Promise<boolean> {
    return this.userState.hasFileArrivedAfterRestore(settings);
  }

  /** Files that must arrive before a v2 receiver can safely accept writes. */
  public getStagedArrivalIssues(
    settings: RssDashboardSettings,
    hydration: FeedStorageHydrationResult,
  ): string[] {
    if (settings.storageMode !== "vault-shards-v2") return [];
    const issues: string[] = [];
    if (hydration.userStateLoaded !== true) {
      issues.push(
        this.userState.isUnreadable()
          ? "user-state.json is corrupt"
          : "user-state.json is missing",
      );
    }
    if (hydration.shardCount < settings.feeds.length) {
      for (const feed of settings.feeds) {
        const health = feed.feedId
          ? this.state.feedShardHealthById.get(feed.feedId)
          : null;
        if (health === "missing" || health === "corrupt") {
          issues.push(
            `${feed.title}: ${health === "missing" ? "feed shard is missing" : "feed shard is corrupt"}`,
          );
        }
      }
    }
    return issues;
  }

  /**
   * Points the article-state store at the device-local journal folder and the
   * settings store's one persistence gate. Called by the settings store, which
   * owns the plugin folder and that gate.
   */
  public configureDeviceLocalJournal(options: {
    pluginDir: string;
    pluginId: string;
    isPersistenceSuppressed: () => boolean;
    getStorageMode: () => RssDashboardSettings["storageMode"];
  }): void {
    this.isPersistenceSuppressed = options.isPersistenceSuppressed;
    this.devicePlugin = {
      pluginDir: options.pluginDir,
      pluginId: options.pluginId,
    };
    this.userState.configureDeviceLocalJournal(options);
  }

  /** An import's storage fields, with another device's plugin folder mapped to this one's. */
  public resolveImportStorageTarget(
    current: StorageImportTarget,
    incoming: Partial<StorageImportTarget>,
  ): StorageImportTarget {
    return resolveStorageImportTarget(
      current,
      incoming,
      this.devicePlugin ?? undefined,
    );
  }

  /**
   * Appends article-state changes to the device-local journal so they survive
   * an abrupt close before the shared snapshot is rewritten. #1387 calls this
   * from the coalesced article-state queue.
   */
  public async recordArticleStateChanges(
    changes: readonly UserStateJournalChange[],
  ): Promise<void> {
    return this.userState.appendChanges(changes);
  }

  public getFeedShardHealth(feed: Feed): FeedShardHealth | null {
    return feed.feedId
      ? (this.state.feedShardHealthById.get(feed.feedId) ?? null)
      : null;
  }

  /** Bytes of the feed's shard when Obsidian Sync Standard would skip it. */
  public getLargeShardBytes(feed: Feed): number | null {
    return feed.feedId
      ? (this.state.largeShardBytesByFeedId.get(feed.feedId) ?? null)
      : null;
  }

  public clearFeedShardHealth(feed: Feed): void {
    if (feed.feedId) {
      this.state.feedShardHealthById.delete(feed.feedId);
      this.state.retainedMissingFeedIds.delete(feed.feedId);
    }
  }

  /**
   * The Own write record of every watched file, shards included (#1422). The
   * settings store reads and writes it for `data.json` and `user-state.json`.
   */
  public get ownWrites(): OwnWriteRecord {
    return this.state.ownWrites;
  }

  /**
   * True when the last hydration found no shard for any feed and the storage
   * folder is hidden, the signature of a second device whose sync tool skips
   * dot-prefixed folders rather than of individually damaged shards.
   */
  public isShardFolderHiddenFromSync(): boolean {
    return this.state.shardFolderHiddenFromSync;
  }

  /**
   * Number of feeds this device has neither loaded from their shard nor
   * refetched since, i.e. feeds it holds no articles for.
   */
  public countUnloadedFeeds(settings: RssDashboardSettings): number {
    return settings.feeds.filter(
      (feed) =>
        Boolean(feed.feedId) &&
        this.hasNothingToRebuild(feed as Feed & { feedId: string }),
    ).length;
  }

  /**
   * A feed whose shard could not be loaded at startup and that has gained no
   * articles since has nothing real to write. Writing its empty in-memory
   * copy would replace a shard that is still syncing in, or that another
   * device holds, with an empty one.
   */
  private hasNothingToRebuild(feed: Feed & { feedId: string }): boolean {
    const health = this.state.feedShardHealthById.get(feed.feedId);
    return (
      (health === "missing" || health === "corrupt") && feed.items.length === 0
    );
  }

  public ensureFeedIds(settings: RssDashboardSettings): boolean {
    let didChange = false;
    let assignedCount = 0;
    for (const feed of settings.feeds) {
      if (!feed.feedId) {
        feed.feedId = createFeedId();
        didChange = true;
        assignedCount += 1;
      }

      feed.items = Array.isArray(feed.items) ? feed.items : [];
    }

    if (didChange) {
      storageLog("Assigned missing feed IDs", { assignedCount });
    }

    return didChange;
  }

  public getFeedLocalStorageAddress(
    settings: RssDashboardSettings,
    feed: Feed,
  ): FeedLocalStorageAddress {
    const isShardBackedMode =
      settings.storageMode === "vault-shards" ||
      settings.storageMode === "vault-shards-v2";

    if (!isShardBackedMode) {
      return {
        mode: "legacy-json",
        address: "data.json",
      };
    }

    const feedId = (feed.feedId ?? "").trim();
    return {
      mode: settings.storageMode,
      address: feedId ? getFeedShardPath(settings.storageFolder, feedId) : "",
    };
  }

  /**
   * `loadedItemsByFeedId` holds the articles already in memory when this is a
   * reload; a feed whose shard is gone keeps them instead of loading empty.
   */
  public async hydrateSettings(
    settings: RssDashboardSettings,
    loadedItemsByFeedId?: ReadonlyMap<string, FeedItem[]>,
  ): Promise<FeedStorageHydrationResult> {
    return hydrateFeedStorage(settings, this.runnerHost, loadedItemsByFeedId);
  }

  /** Reads an orphaned v2 shard only after validating its identity and items. */
  public async readVerifiedOrphanFeedItems(
    settings: RssDashboardSettings,
    feedId: string,
    expectedFeedUrl: string,
  ): Promise<FeedItem[] | null> {
    if (
      settings.storageMode !== "vault-shards-v2" ||
      !/^[A-Za-z0-9_-]+$/.test(feedId)
    ) {
      return null;
    }

    try {
      const raw = await this.app.vault.adapter.read(
        getFeedShardPath(settings.storageFolder, feedId),
      );
      const parsed = JSON.parse(raw) as Partial<FeedItemsShard>;
      const parsedFeedUrl = parsed.feedUrl;
      const storedFeedUrl =
        typeof parsedFeedUrl === "string"
          ? normalizeUrlForComparison(parsedFeedUrl)
          : null;
      const normalizedExpectedFeedUrl =
        normalizeUrlForComparison(expectedFeedUrl);
      if (
        parsed.version !== SHARD_VERSION ||
        parsed.feedId !== feedId ||
        typeof parsedFeedUrl !== "string" ||
        !storedFeedUrl ||
        !normalizedExpectedFeedUrl ||
        storedFeedUrl !== normalizedExpectedFeedUrl ||
        !Array.isArray(parsed.items)
      ) {
        return null;
      }
      const items = dropInvalidShardItems(parsed.items);
      if (items.length !== parsed.items.length) return null;

      const orphanFeed: Feed = {
        feedId,
        title: "",
        url: parsedFeedUrl,
        folder: "",
        items: cloneJson(items),
        lastUpdated: 0,
      };
      this.state.hydratedShardGuidsByFeedId.set(
        feedId,
        new Set(orphanFeed.items.map((item) => item.guid)),
      );
      await this.userState.applyToFeed(settings, orphanFeed);
      return orphanFeed.items;
    } catch {
      return null;
    }
  }

  /**
   * Re-applies the persisted article state to the loaded items in place,
   * replaying the device-local journal over it. Unlike a full settings load it
   * keeps the settings object, so a pending settings edit survives (#1418).
   */
  public async refreshArticleState(
    settings: RssDashboardSettings,
  ): Promise<void> {
    await this.userState.applyToFeeds(settings);
    await this.userState.completeLoad();
  }

  /**
   * The settings in the form a save writes to `data.json`, to compare with
   * another snapshot. A feed without an id stays without one: a save would give
   * it a new id each time, so the same feed would not match itself.
   */
  public snapshotSettings(
    settings: RssDashboardSettings,
  ): Record<string, unknown> {
    const snapshot = this.createPersistedSettings(settings);
    return {
      ...snapshot,
      feeds: snapshot.feeds.map((feed, index) => ({
        ...feed,
        feedId: settings.feeds[index]?.feedId,
      })),
    };
  }

  /** The feeds that a later save compares with to find deletes (#2259). */
  public knownFeeds(): KnownFeeds {
    return this.state.knownFeeds;
  }

  /**
   * Takes a feed list that a load or merge settled on, so a feed it left out
   * does not read as deleted by the user.
   */
  public noteKnownFeeds(known: KnownFeeds): void {
    this.state.knownFeeds = known;
  }

  /** The same form of the settings as this device last saved or loaded them. */
  public lastSavedSettings(): Record<string, unknown> | null {
    const json = this.state.lastPersistedMetadataJson;
    return json === null ? null : (JSON.parse(json) as Record<string, unknown>);
  }

  /**
   * Compares the next save with these settings, the ones `data.json` holds,
   * so an edit that a load kept but could not save is written then (#2227).
   */
  public resetLastSavedSettings(stored: Record<string, unknown>): void {
    this.state.lastPersistedMetadataJson = JSON.stringify(stored, null, 2);
  }

  /** Resolves once no requested `user-state.json` save is still running. */
  public settleUserStateSaves(): Promise<void> {
    return this.userState.settleSaves();
  }

  /**
   * Finishes a settings load's article-state work once the write gate has
   * reopened, dropping the journal records the snapshot read during that load
   * already covers. Hydration cannot do it itself: the gate is closed for the
   * whole load (#1520).
   */
  public async completeUserStateLoad(): Promise<void> {
    await this.userState.completeLoad();
  }

  /** Forgets the last known article state of feeds that are not listed. */
  public forgetUnlistedArticleState(settings: RssDashboardSettings): void {
    this.userState.forgetUnlistedStates(settings);
  }

  /** Whether the loaded `user-state.json` lacked a change of this device. */
  public userStateLacksChangesOfThisDevice(): boolean {
    return this.userState.lacksChangesOfThisDevice();
  }

  public async persistSettings(
    settings: RssDashboardSettings,
    saveData: (data: unknown) => Promise<void>,
    options: PersistSettingsOptions = {},
  ): Promise<FeedStoragePersistResult> {
    if (this.isPersistenceSuppressed?.()) {
      throw new StorageWriteBlockedError();
    }
    return persistFeedStorage(settings, saveData, options, this.runnerHost);
  }

  /**
   * Captures the readable v1 shard JSON per feedId. A feed whose shard is
   * missing or unreadable is absent from the result, which the frozen importer
   * reports as blocking.
   */
  public async captureDeprecatedShardJson(
    settings: RssDashboardSettings,
  ): Promise<Map<string, string>> {
    const shardJsonByFeedId = new Map<string, string>();
    for (const feed of settings.feeds) {
      if (!feed.feedId) continue;
      const shardPath = getFeedShardPath(settings.storageFolder, feed.feedId);
      try {
        const content = await this.app.vault.adapter.read(shardPath);
        const shard = JSON.parse(content) as {
          feedId?: unknown;
          items?: unknown[];
        };
        if (
          shard.feedId !== feed.feedId ||
          !Array.isArray(shard.items) ||
          dropInvalidShardItems(shard.items).length !== shard.items.length
        ) {
          continue;
        }
        shardJsonByFeedId.set(feed.feedId, content);
      } catch {
        // Leave absent: the importer treats a missing or invalid shard as unreadable.
      }
    }
    return shardJsonByFeedId;
  }

  /**
   * Stages the complete Shard storage v2 dataset into the destination: feed
   * shards (article state stripped), metadata, and article state. The source
   * is not touched; the frozen importer switches the startup record only
   * after this destination verifies.
   */
  public async stageV2Destination(
    destinationSettings: RssDashboardSettings,
    migrationFingerprint: string,
  ): Promise<void> {
    this.assertV2MigrationDestinationSettings(destinationSettings);
    const storageFolder = normalizeFolderPath(
      destinationSettings.storageFolder,
    );
    const metadataFolder = normalizeFolderPath(
      destinationSettings.metadataStorageFolder,
    );
    const marker = this.v2MigrationMarker(
      metadataFolder,
      storageFolder,
      migrationFingerprint,
    );
    await this.prepareV2MigrationDestination(destinationSettings, marker);
    await this.app.vault.adapter.mkdir(storageFolder);
    await this.app.vault.adapter.mkdir(metadataFolder);

    for (const feed of destinationSettings.feeds) {
      if (!feed.feedId) continue;
      const shard = createFeedShard(feed as Feed & { feedId: string }, true);
      await this.app.vault.adapter.write(
        getFeedShardPath(storageFolder, feed.feedId),
        `${JSON.stringify(shard, null, 2)}\n`,
      );
    }

    const persisted = this.createPersistedSettings(destinationSettings);
    await this.app.vault.adapter.write(
      `${metadataFolder}/data.json`,
      `${JSON.stringify(withSyncNonce(persisted), null, 2)}\n`,
    );

    await this.userState.save(destinationSettings, {
      authoritativeLoadedState: true,
    });
  }

  /**
   * Verifies the staged destination is complete: metadata parses, every feed
   * has a shard that parses and names that feed, and article state (when the
   * vault has any) parses.
   */
  public async verifyV2Destination(
    destinationSettings: RssDashboardSettings,
    migrationFingerprint: string,
  ): Promise<void> {
    this.assertV2MigrationDestinationSettings(destinationSettings);
    const storageFolder = normalizeFolderPath(
      destinationSettings.storageFolder,
    );
    const metadataFolder = normalizeFolderPath(
      destinationSettings.metadataStorageFolder,
    );
    const marker = this.v2MigrationMarker(
      metadataFolder,
      storageFolder,
      migrationFingerprint,
    );
    await this.assertV2MigrationDestinationOwned(destinationSettings, marker);

    const metadataText = await this.app.vault.adapter.read(
      `${metadataFolder}/data.json`,
    );
    const persistedMetadata = this.parseMigrationArtifact(
      metadataText,
      `metadata in "${metadataFolder}"`,
    );
    const expectedMetadata = this.createPersistedSettings(destinationSettings);
    if (
      comparableSnapshotJson(persistedMetadata) !==
      comparableSnapshotJson(expectedMetadata)
    ) {
      throw new Error(
        `Staged metadata in "${metadataFolder}" is incomplete or does not match the migration source.`,
      );
    }

    for (const feed of destinationSettings.feeds) {
      if (!feed.feedId) continue;
      const shardText = await this.app.vault.adapter.read(
        getFeedShardPath(storageFolder, feed.feedId),
      );
      const parsed = this.parseMigrationArtifact(
        shardText,
        `shard for "${feed.title}"`,
      ) as Partial<FeedItemsShard>;
      const expected = createFeedShard(feed as Feed & { feedId: string }, true);
      const { updatedAt: _actualUpdatedAt, ...actualContent } = parsed;
      const { updatedAt: _expectedUpdatedAt, ...expectedContent } = expected;
      void _actualUpdatedAt;
      void _expectedUpdatedAt;
      if (
        comparableSnapshotJson(actualContent) !==
        comparableSnapshotJson(expectedContent)
      ) {
        throw new Error(
          `Staged shard for "${feed.title}" is incomplete or does not match the migration source.`,
        );
      }
    }

    const userStatePath = `${metadataFolder}/user-state.json`;
    const expectedStates =
      this.expectedMigrationArticleStates(destinationSettings);
    if (!(await this.app.vault.adapter.exists(userStatePath))) {
      if (expectedStates.size > 0) {
        throw new Error(
          `Staged user-state.json in "${metadataFolder}" is missing expected article state.`,
        );
      }
      return;
    }

    const parsedUserState = this.parseMigrationArtifact(
      await this.app.vault.adapter.read(userStatePath),
      `article state in "${metadataFolder}"`,
    ) as Partial<UserStateFile>;
    if (
      typeof parsedUserState.version !== "number" ||
      parsedUserState.states === null ||
      typeof parsedUserState.states !== "object" ||
      Array.isArray(parsedUserState.states)
    ) {
      throw new Error(
        `Staged user-state.json in "${metadataFolder}" is incomplete.`,
      );
    }
    for (const [key, expectedState] of expectedStates) {
      const actualState = parsedUserState.states[key];
      if (
        !actualState ||
        comparableSnapshotJson(actualState) !==
          comparableSnapshotJson(expectedState)
      ) {
        throw new Error(
          `Staged user-state.json in "${metadataFolder}" is missing or has incomplete article state for "${key}".`,
        );
      }
    }
  }

  public async completeV2MigrationDestination(
    destinationSettings: RssDashboardSettings,
    migrationFingerprint: string,
  ): Promise<void> {
    this.assertV2MigrationDestinationSettings(destinationSettings);
    const metadataFolder = normalizeFolderPath(
      destinationSettings.metadataStorageFolder,
    );
    const storageFolder = normalizeFolderPath(
      destinationSettings.storageFolder,
    );
    const marker = this.v2MigrationMarker(
      metadataFolder,
      storageFolder,
      migrationFingerprint,
    );
    const markerPath = `${metadataFolder}/${V2_MIGRATION_MARKER}`;
    const markerTempPath = `${markerPath}.tmp`;
    try {
      if (await this.app.vault.adapter.exists(markerPath)) {
        await this.assertV2MigrationMarkerMatches(markerPath, marker);
        await this.app.vault.adapter.remove(markerPath);
      }
      if (await this.app.vault.adapter.exists(markerTempPath)) {
        await this.assertV2MigrationMarkerMatches(markerTempPath, marker);
        await this.app.vault.adapter.remove(markerTempPath);
      }
    } catch (error) {
      // The startup record already points to the complete v2 dataset. Leaving
      // a matching marker behind is harmless and allows later cleanup.
      storageError("Failed to remove completed v2 migration marker", error, {
        markerPath,
      });
    }
  }

  private v2MigrationMarker(
    metadataFolder: string,
    storageFolder: string,
    fingerprint: string,
  ): V2MigrationMarker {
    return {
      version: 1,
      fingerprint,
      metadataFolder,
      storageFolder,
    };
  }

  private assertV2MigrationDestinationSettings(
    settings: RssDashboardSettings,
  ): void {
    if (
      settings.storageMode !== "vault-shards-v2" ||
      settings.metadataStorageMode !== "vault-location" ||
      settings.metadataStorageSchemaVersion !== 2 ||
      normalizeFolderPath(settings.storageFolder) === "" ||
      normalizeFolderPath(settings.metadataStorageFolder) === ""
    ) {
      throw new Error(
        "Migration staging requires a complete Shard storage v2 destination.",
      );
    }
  }

  private async prepareV2MigrationDestination(
    destinationSettings: RssDashboardSettings,
    marker: V2MigrationMarker,
  ): Promise<void> {
    const metadataFolder = marker.metadataFolder;
    const storageFolder = marker.storageFolder;
    const markerPath = `${metadataFolder}/${V2_MIGRATION_MARKER}`;
    const markerTempPath = `${markerPath}.tmp`;
    const allowedFiles = this.expectedV2MigrationFiles(
      destinationSettings,
      markerPath,
      markerTempPath,
    );
    const existingFiles = await this.listV2MigrationFiles(
      metadataFolder,
      storageFolder,
    );
    if (existingFiles.some((path) => !allowedFiles.has(path))) {
      throw new MigrationDestinationConflictError(metadataFolder);
    }

    const markerExists = await this.app.vault.adapter.exists(markerPath);
    const markerTempExists =
      await this.app.vault.adapter.exists(markerTempPath);
    if (markerExists) {
      await this.assertV2MigrationMarkerMatches(markerPath, marker);
      if (markerTempExists) {
        await this.assertV2MigrationMarkerMatches(markerTempPath, marker);
        await this.app.vault.adapter.remove(markerTempPath);
      }
      return;
    }

    if (markerTempExists) {
      await this.assertV2MigrationMarkerMatches(markerTempPath, marker);
      await this.app.vault.adapter.rename(markerTempPath, markerPath);
      return;
    }

    if (existingFiles.length > 0) {
      throw new MigrationDestinationConflictError(metadataFolder);
    }

    await this.app.vault.adapter.mkdir(metadataFolder);
    await this.app.vault.adapter.write(
      markerTempPath,
      `${JSON.stringify(marker, null, 2)}\n`,
    );
    await this.app.vault.adapter.rename(markerTempPath, markerPath);
  }

  private async assertV2MigrationDestinationOwned(
    destinationSettings: RssDashboardSettings,
    marker: V2MigrationMarker,
  ): Promise<void> {
    const markerPath = `${marker.metadataFolder}/${V2_MIGRATION_MARKER}`;
    const markerTempPath = `${markerPath}.tmp`;
    const allowedFiles = this.expectedV2MigrationFiles(
      destinationSettings,
      markerPath,
      markerTempPath,
    );
    const existingFiles = await this.listV2MigrationFiles(
      marker.metadataFolder,
      marker.storageFolder,
    );
    if (existingFiles.some((path) => !allowedFiles.has(path))) {
      throw new MigrationDestinationConflictError(marker.metadataFolder);
    }

    if (!(await this.app.vault.adapter.exists(markerPath))) {
      throw new MigrationDestinationConflictError(marker.metadataFolder);
    }
    await this.assertV2MigrationMarkerMatches(markerPath, marker);
    if (await this.app.vault.adapter.exists(markerTempPath)) {
      await this.assertV2MigrationMarkerMatches(markerTempPath, marker);
    }
  }

  private async assertV2MigrationMarkerMatches(
    path: string,
    expected: V2MigrationMarker,
  ): Promise<void> {
    try {
      const parsed = this.parseMigrationArtifact(
        await this.app.vault.adapter.read(path),
        `migration marker in "${expected.metadataFolder}"`,
      );
      if (migrationMarkerMatches(parsed, expected)) return;
    } catch {
      // Malformed or mismatched ownership data must fail closed as a conflict.
    }
    throw new MigrationDestinationConflictError(expected.metadataFolder);
  }

  private expectedV2MigrationFiles(
    destinationSettings: RssDashboardSettings,
    markerPath: string,
    markerTempPath: string,
  ): Set<string> {
    const metadataFolder = normalizeFolderPath(
      destinationSettings.metadataStorageFolder,
    );
    const storageFolder = normalizeFolderPath(
      destinationSettings.storageFolder,
    );
    const allowed = new Set([
      markerPath,
      markerTempPath,
      `${metadataFolder}/data.json`,
      `${metadataFolder}/user-state.json`,
      `${metadataFolder}/user-state.json.tmp`,
    ]);
    for (const feed of destinationSettings.feeds) {
      if (feed.feedId) {
        allowed.add(getFeedShardPath(storageFolder, feed.feedId));
      }
    }
    return allowed;
  }

  private async listV2MigrationFiles(
    metadataFolder: string,
    storageFolder: string,
  ): Promise<string[]> {
    const roots = [...new Set([metadataFolder, storageFolder])].filter(
      (path, index, paths) =>
        !paths.some(
          (other, otherIndex) =>
            otherIndex !== index && pathWithin(path, other),
        ),
    );
    const files = new Set<string>();
    for (const root of roots) {
      for (const path of await listFilesRecursively(
        this.app.vault.adapter,
        root,
      )) {
        files.add(path);
      }
    }
    return [...files];
  }

  private parseMigrationArtifact(
    text: string,
    label: string,
  ): Record<string, unknown> {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Report all malformed artifacts through the same migration boundary.
    }
    throw new Error(`Staged ${label} is invalid.`);
  }

  private expectedMigrationArticleStates(
    settings: RssDashboardSettings,
  ): Map<string, ArticleUserState> {
    const states = new Map<string, ArticleUserState>();
    for (const feed of settings.feeds) {
      if (!feed.feedId) continue;
      for (const item of feed.items ?? []) {
        const state = expectedArticleState(item);
        if (state) states.set(`${feed.feedId}:${item.guid}`, state);
      }
    }
    return states;
  }

  public async repairVaultShards(
    settings: RssDashboardSettings,
    saveData: (data: unknown) => Promise<void>,
  ): Promise<RepairResult> {
    if (settings.storageMode !== "vault-shards-v2") {
      return { skippedFeedCount: settings.feeds.length };
    }
    storageLog("Repairing vault shards", {
      mode: settings.storageMode,
      folder: normalizeFolderPath(settings.storageFolder),
      feedCount: settings.feeds.length,
    });
    settings.storageFolder = normalizeFolderPath(settings.storageFolder);
    await this.persistSettings(settings, saveData, {
      forceAllShards: true,
      forceMetadata: true,
    });
    let skippedFeedCount = 0;
    for (const feed of settings.feeds) {
      if (
        feed.feedId &&
        this.hasNothingToRebuild(feed as Feed & { feedId: string })
      ) {
        skippedFeedCount += 1;
      } else {
        this.clearFeedShardHealth(feed);
      }
    }
    this.lastRepairResult =
      skippedFeedCount > 0
        ? `${new Date().toLocaleString()}. Skipped ${skippedFeedCount} feeds with no articles to rebuild from.`
        : `Succeeded at ${new Date().toLocaleString()}`;
    storageLog("Completed vault shard repair", {
      folder: settings.storageFolder,
      skippedFeedCount,
    });
    return { skippedFeedCount };
  }

  /**
   * Describes what `repairVaultShards` would do without writing anything, so
   * the user can back out before shards are rewritten from memory.
   */
  public async previewRepairVaultShards(
    settings: RssDashboardSettings,
  ): Promise<RepairPreview> {
    const preview: RepairPreview = {
      rewriteCount: 0,
      skippedFeedTitles: [],
      shrinkingFeeds: [],
    };
    if (settings.storageMode !== "vault-shards-v2") return preview;
    for (const feed of settings.feeds) {
      if (!feed.feedId) continue;
      if (this.hasNothingToRebuild(feed as Feed & { feedId: string })) {
        preview.skippedFeedTitles.push(feed.title);
        continue;
      }
      preview.rewriteCount += 1;
      const onDiskCount = await this.readShardItemCount(
        getFeedShardPath(settings.storageFolder, feed.feedId),
        feed.feedId,
      );
      if (onDiskCount !== null && onDiskCount > feed.items.length) {
        preview.shrinkingFeeds.push({
          title: feed.title,
          onDiskCount,
          afterRepairCount: feed.items.length,
        });
      }
    }
    return preview;
  }

  /** Article count of a readable shard for `feedId`, otherwise null. */
  private async readShardItemCount(
    shardPath: string,
    feedId: string,
  ): Promise<number | null> {
    if (!(await this.app.vault.adapter.exists(shardPath))) return null;
    try {
      const parsed = JSON.parse(
        await this.app.vault.adapter.read(shardPath),
      ) as Partial<FeedItemsShard>;
      return parsed.feedId === feedId && Array.isArray(parsed.items)
        ? dropInvalidShardItems(parsed.items).length
        : null;
    } catch {
      return null;
    }
  }

  public buildFeedBundle(settings: RssDashboardSettings): FeedBundle {
    this.ensureFeedIds(settings);

    return {
      version: SHARD_VERSION,
      exportedAt: Date.now(),
      feeds: cloneJson(this.toPersistedFeeds(settings.feeds)),
      folders: cloneJson(settings.folders),
      availableTags: cloneJson(settings.availableTags),
      shards: settings.feeds
        .filter((feed): feed is Feed & { feedId: string } =>
          Boolean(feed.feedId),
        )
        .map((feed) => createFeedShard(feed)),
    };
  }

  public buildSettingsBundle(settings: RssDashboardSettings): SettingsBundle {
    const {
      feeds: _feeds,
      folders: _folders,
      availableTags: _availableTags,
      playbackQueue: _playbackQueue,
      deletedArticles: _deletedArticles,
      ...rest
    } = settings;
    void _feeds;
    void _folders;
    void _availableTags;
    void _playbackQueue;
    void _deletedArticles;
    const settingsOnly = cloneJson(rest);
    settingsOnly.storageFolder = normalizeFolderPath(
      settingsOnly.storageFolder,
    );

    return {
      version: SHARD_VERSION,
      exportedAt: Date.now(),
      metadataStorageMode: settings.metadataStorageMode,
      metadataStorageFolder: settings.metadataStorageFolder,
      settings: settingsOnly,
    };
  }

  public buildPortableDataBundle(
    settings: RssDashboardSettings,
  ): PortableDataBundle {
    const feedBundle = this.buildFeedBundle(settings);
    const settingsBundle = this.buildSettingsBundle(settings);

    return {
      version: SHARD_VERSION,
      exportedAt: Date.now(),
      storageMode: settings.storageMode,
      storageFolder: settings.storageFolder,
      metadataStorageMode: settingsBundle.metadataStorageMode,
      metadataStorageFolder: settingsBundle.metadataStorageFolder,
      metadata: {
        ...settingsBundle.settings,
        feeds: feedBundle.feeds,
        folders: feedBundle.folders,
        availableTags: feedBundle.availableTags,
        ...(settings.playbackQueue && {
          playbackQueue: cloneJson(settings.playbackQueue),
        }),
        ...(settings.deletedArticles && {
          deletedArticles: cloneJson(settings.deletedArticles),
        }),
      },
      shards: feedBundle.shards,
      markdownMirrorFallbackPlanned: true,
    };
  }

  public validatePortableDataBundle(input: unknown): PortableDataBundle {
    return parsePortableDataBundle(input);
  }

  public async importPortableDataBundle(
    input: unknown,
    settings: RssDashboardSettings,
    saveData: (data: unknown) => Promise<void>,
  ): Promise<void> {
    if (isDeprecatedStorageMode(settings.storageMode)) return;
    const bundle = this.validatePortableDataBundle(input);
    const backupBundle = this.buildPortableDataBundle(settings);

    storageLog("Starting portable bundle import", {
      sourceMode: bundle.storageMode,
      sourceFeedCount: bundle.metadata.feeds.length,
      sourceShardCount: bundle.shards.length,
    });

    try {
      const shardItemsByFeedId = new Map(
        bundle.shards.map((shard) => [shard.feedId, cloneJson(shard.items)]),
      );
      const importedMetadata = cloneJson(bundle.metadata);
      // Two-way sync starts only after the user confirmed a comparison (#2264).
      delete importedMetadata.freshRssTwoWay;
      const importedFeeds = importedMetadata.feeds.map((feed) => {
        const feedItems = feed.feedId
          ? shardItemsByFeedId.get(feed.feedId)
          : undefined;
        return {
          ...feed,
          items: Array.isArray(feedItems) ? feedItems : [],
        };
      });
      const storageTarget = this.resolveImportStorageTarget(settings, {
        storageMode: bundle.storageMode ?? importedMetadata.storageMode,
        storageFolder: importedMetadata.storageFolder,
        metadataStorageMode: bundle.metadataStorageMode,
        metadataStorageFolder: bundle.metadataStorageFolder,
      });

      const nextSettings = {
        ...settings,
        ...importedMetadata,
        ...storageTarget,
        ...(importedMetadata.playbackQueue && {
          playbackQueue: replaceQueue(
            settings.playbackQueue,
            importedMetadata.playbackQueue,
          ),
        }),
        // The save puts back what the backup holds; other deletes stand.
        deletedArticles: mergeDeletedArticles(
          settings.deletedArticles,
          importedMetadata.deletedArticles,
        ),
        feeds: importedFeeds,
      } as RssDashboardSettings;

      Object.assign(settings, cloneJson(nextSettings));

      await this.persistSettings(settings, saveData, {
        forceAllShards: true,
        forceMetadata: true,
        replacesFeedList: true,
        authoritativeArticleState: true,
        restoresArticlePresence: true,
      });

      storageLog("Completed portable bundle import", {
        mode: settings.storageMode,
        folder: settings.storageFolder,
        feedCount: settings.feeds.length,
      });
    } catch (error) {
      storageError(
        "Portable bundle import failed; restoring previous state",
        error,
      );

      try {
        const backupShardItemsByFeedId = new Map(
          backupBundle.shards.map((shard) => [
            shard.feedId,
            cloneJson(shard.items),
          ]),
        );
        const rollbackSettings = {
          ...settings,
          playbackQueue: undefined,
          deletedArticles: undefined,
          ...backupBundle.metadata,
          storageMode: backupBundle.storageMode,
          storageFolder: normalizeFolderPath(
            backupBundle.metadata.storageFolder,
          ),
          metadataStorageMode:
            backupBundle.metadataStorageMode ?? settings.metadataStorageMode,
          metadataStorageFolder:
            backupBundle.metadataStorageFolder ??
            settings.metadataStorageFolder,
          feeds: backupBundle.metadata.feeds.map((feed) => ({
            ...feed,
            items: feed.feedId
              ? (backupShardItemsByFeedId.get(feed.feedId) ?? [])
              : [],
          })),
        } as RssDashboardSettings;

        Object.assign(settings, cloneJson(rollbackSettings));
        await this.persistSettings(settings, saveData, {
          forceAllShards: true,
          forceMetadata: true,
          replacesFeedList: true,
          authoritativeArticleState: true,
        });
        storageLog(
          "Restored previous state after failed portable bundle import",
        );
      } catch (rollbackError) {
        storageError(
          "Rollback failed after portable bundle import failure",
          rollbackError,
        );
      }

      throw error;
    }
  }

  public validateFeedBundle(input: unknown): FeedBundle {
    return parseFeedBundle(input);
  }

  public async importFeedBundle(
    input: unknown,
    settings: RssDashboardSettings,
    saveData: (data: unknown) => Promise<void>,
  ): Promise<void> {
    if (isDeprecatedStorageMode(settings.storageMode)) return;
    const bundle = this.validateFeedBundle(input);
    const backupBundle = this.buildFeedBundle(settings);

    storageLog("Starting feed bundle import", {
      sourceFeedCount: bundle.feeds.length,
      sourceShardCount: bundle.shards.length,
    });

    try {
      const shardItemsByFeedId = new Map(
        bundle.shards.map((shard) => [shard.feedId, cloneJson(shard.items)]),
      );
      const importedFeeds = cloneJson(bundle.feeds).map((feed) => {
        const feedItems = feed.feedId
          ? shardItemsByFeedId.get(feed.feedId)
          : undefined;
        return {
          ...feed,
          items: Array.isArray(feedItems) ? feedItems : [],
        };
      });

      settings.feeds = importedFeeds;
      settings.folders = cloneJson(bundle.folders);
      settings.availableTags = cloneJson(bundle.availableTags);

      await this.persistSettings(settings, saveData, {
        forceAllShards: true,
        forceMetadata: true,
        replacesFeedList: true,
        authoritativeArticleState: true,
        restoresArticlePresence: true,
      });

      storageLog("Completed feed bundle import", {
        feedCount: settings.feeds.length,
      });
    } catch (error) {
      storageError(
        "Feed bundle import failed; restoring previous state",
        error,
      );

      try {
        const backupShardItemsByFeedId = new Map(
          backupBundle.shards.map((shard) => [
            shard.feedId,
            cloneJson(shard.items),
          ]),
        );
        settings.feeds = cloneJson(backupBundle.feeds).map((feed) => ({
          ...feed,
          items: feed.feedId
            ? (backupShardItemsByFeedId.get(feed.feedId) ?? [])
            : [],
        }));
        settings.folders = cloneJson(backupBundle.folders);
        settings.availableTags = cloneJson(backupBundle.availableTags);

        await this.persistSettings(settings, saveData, {
          forceAllShards: true,
          forceMetadata: true,
          replacesFeedList: true,
          authoritativeArticleState: true,
        });
        storageLog("Restored previous state after failed feed bundle import");
      } catch (rollbackError) {
        storageError(
          "Rollback failed after feed bundle import failure",
          rollbackError,
        );
      }

      throw error;
    }
  }

  public validateSettingsBundle(input: unknown): SettingsBundle {
    return parseSettingsBundle(input);
  }

  public async importSettingsBundle(
    input: unknown,
    settings: RssDashboardSettings,
    saveData: (data: unknown) => Promise<void>,
  ): Promise<void> {
    if (isDeprecatedStorageMode(settings.storageMode)) return;
    const bundle = this.validateSettingsBundle(input);
    const backupBundle = this.buildSettingsBundle(settings);

    storageLog("Starting settings bundle import", {
      sourceStorageMode: bundle.settings.storageMode,
    });

    try {
      const storageTarget = this.resolveImportStorageTarget(settings, {
        storageMode: bundle.settings.storageMode,
        storageFolder: bundle.settings.storageFolder,
        metadataStorageMode:
          bundle.metadataStorageMode ?? bundle.settings.metadataStorageMode,
        metadataStorageFolder:
          bundle.metadataStorageFolder ?? bundle.settings.metadataStorageFolder,
      });
      // Merge nested groups while the current settings are still intact, so a
      // group the bundle carries only in part keeps its omitted keys.
      Object.assign(
        settings,
        mergeImportedSettingsGroups(settings, cloneJson(bundle.settings)),
      );
      Object.assign(settings, storageTarget);

      await this.persistSettings(settings, saveData, {
        forceAllShards: true,
        forceMetadata: true,
      });

      storageLog("Completed settings bundle import", {
        mode: settings.storageMode,
      });
    } catch (error) {
      storageError(
        "Settings bundle import failed; restoring previous state",
        error,
      );

      try {
        Object.assign(settings, cloneJson(backupBundle.settings));
        settings.storageFolder = normalizeFolderPath(settings.storageFolder);
        settings.metadataStorageMode =
          backupBundle.metadataStorageMode ?? settings.metadataStorageMode;
        settings.metadataStorageFolder =
          backupBundle.metadataStorageFolder ?? settings.metadataStorageFolder;

        await this.persistSettings(settings, saveData, {
          forceAllShards: true,
          forceMetadata: true,
        });
        storageLog(
          "Restored previous state after failed settings bundle import",
        );
      } catch (rollbackError) {
        storageError(
          "Rollback failed after settings bundle import failure",
          rollbackError,
        );
      }

      throw error;
    }
  }

  public getStatus(settings: RssDashboardSettings): FeedStorageStatus {
    const shardCount = settings.feeds.filter((feed) => feed.feedId).length;
    return {
      mode: settings.storageMode,
      folder: normalizeFolderPath(settings.storageFolder),
      shardCount,
      feedCount: settings.feeds.length,
      migrationReady:
        settings.storageMode === "legacy-json" &&
        settings.feeds.some((feed) => (feed.items?.length ?? 0) > 0),
      lastRepairResult: this.lastRepairResult,
    };
  }

  private toPersistedFeeds(feeds: Feed[]): PersistedFeedConfig[] {
    return feeds.map((feed) => {
      const { items: _items, feedId, ...config } = feed;
      void _items;
      return {
        ...config,
        feedId: feedId ?? createFeedId(),
      };
    });
  }

  private createPersistedSettings(
    settings: RssDashboardSettings,
  ): PersistedRssDashboardSettings {
    const cloned = cloneJson({
      ...settings,
      feeds: settings.feeds.map(withoutItems),
    });

    return {
      ...cloned,
      storageFolder: normalizeFolderPath(cloned.storageFolder),
      feeds: this.toPersistedFeeds(cloned.feeds),
    };
  }

  private capturePersistedState(
    settings: RssDashboardSettings,
    loadedShards: ReadonlyMap<string, LoadedShard> = new Map(),
  ): void {
    if (
      settings.storageMode === "vault-shards" ||
      settings.storageMode === "vault-shards-v2"
    ) {
      this.state.lastPersistedMetadataJson = JSON.stringify(
        this.createPersistedSettings(settings),
        null,
        2,
      );
      const isV2 = settings.storageMode === "vault-shards-v2";
      const baselines = new ShardBaselines();
      for (const feed of settings.feeds) {
        const feedId = feed.feedId;
        if (!feedId) continue;
        const loaded = loadedShards.get(feedId);
        if (loaded) {
          baselines.setDeferred(feedId, () =>
            createLoadedShardBaseline(feedId, loaded, isV2),
          );
        } else {
          baselines.set(feedId, createComparableFeedShardJson(feed, isV2));
        }
      }
      this.state.lastPersistedShardJsonByFeedId = baselines;
      this.state.lastStorageFolderPath = normalizeFolderPath(
        settings.storageFolder,
      );
      return;
    }

    this.state.lastPersistedMetadataJson = JSON.stringify(
      cloneJson(settings),
      null,
      2,
    );
    this.state.lastPersistedShardJsonByFeedId.clear();
    this.state.lastStorageFolderPath = null;
  }

  /**
   * Removes `folderPath` if it is empty and reports whether it did. A folder
   * that still holds anything (a shard skipped because its feed never loaded,
   * `user-state.json`, or a user's own file) is kept.
   *
   * An indexed folder goes to the user's trash through the file manager, as
   * Obsidian's guidelines require for deletions. A dot-prefixed folder is not
   * indexed, so it can only be removed by path. That call passes
   * `recursive: true` because desktop Obsidian implements `rmdir` with
   * `fs.rm`, which refuses any directory otherwise, even an empty one, and
   * mobile always removes recursively. The emptiness check just before it is
   * therefore the only guard, on every platform.
   */
  private async removeFolderIfEmpty(folderPath: string): Promise<boolean> {
    if (!(await this.app.vault.adapter.exists(folderPath))) return false;
    // `adapter.list` also sees hidden entries the vault index leaves out.
    const { files, folders } = await this.app.vault.adapter.list(folderPath);
    if (files.length > 0 || folders.length > 0) return false;

    try {
      const indexed = this.app.vault.getAbstractFileByPath(folderPath);
      if (indexed instanceof TFolder) {
        await this.app.fileManager.trashFile(indexed);
      } else {
        await this.app.vault.adapter.rmdir(folderPath, true);
      }
    } catch (error) {
      storageError("Failed to remove empty storage folder", error, {
        folderPath,
      });
      return false;
    }
    storageLog("Removed empty storage folder", { folderPath });
    return true;
  }

  private async pruneEmptyParentFolders(folderPath: string): Promise<void> {
    let currentPath = this.getParentFolderPath(folderPath);

    while (currentPath) {
      if (
        (await this.app.vault.adapter.exists(currentPath)) &&
        !(await this.removeFolderIfEmpty(currentPath))
      ) {
        break;
      }
      currentPath = this.getParentFolderPath(currentPath);
    }
  }

  private async removeShardFile(shardPath: string): Promise<boolean> {
    this.state.ownWrites.forget(shardPath);
    const indexed = this.app.vault.getAbstractFileByPath(shardPath);
    if (indexed) {
      await this.app.fileManager.trashFile(indexed);
      return true;
    }

    // Obsidian never indexes dot-folders, so a shard in the default
    // `.rss-dashboard-data/feeds` has no TFile and can only be removed by path.
    if (await this.app.vault.adapter.exists(shardPath)) {
      await this.app.vault.adapter.remove(shardPath);
      return true;
    }
    return false;
  }

  private getParentFolderPath(folderPath: string): string | null {
    const lastSlashIndex = folderPath.lastIndexOf("/");
    if (lastSlashIndex <= 0) {
      return null;
    }

    return folderPath.slice(0, lastSlashIndex);
  }

  public async findOrphanedUserState(
    settings: RssDashboardSettings,
  ): Promise<string | null> {
    return this.userState.findOrphaned(settings);
  }

  public async loadUserState(
    settings: RssDashboardSettings,
  ): Promise<UserStateFile | null> {
    return this.userState.load(settings);
  }

  public async saveUserStateFromFeeds(
    settings: RssDashboardSettings,
  ): Promise<void> {
    return this.userState.save(settings);
  }
}
