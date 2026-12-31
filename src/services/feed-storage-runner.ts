import { App, Notice, Platform, TFile, TFolder } from "obsidian";
import type {
  Feed,
  FeedItem,
  FeedItemsShard,
  FeedShardHealth,
  PersistedRssDashboardSettings,
  RssDashboardSettings,
} from "../types/types";
import {
  comparableFromText,
  type FileStamp,
  type OwnWriteRecord,
} from "./own-write-record";
import {
  type KnownFeeds,
  knownFeedsOf,
  recordFeedRemovals,
} from "./feed-removals";
import { FeedFileReader } from "./feed-file-reader";
import { ConcurrencySemaphore } from "../utils/concurrency";
import { withSyncNonce } from "./storage-json";
import type { ShardBaselines } from "./shard-baselines";
import type { UserStateStore } from "./user-state-store";
import {
  dropDeletedArticles,
  restoreHeldArticles,
  withoutDeletedArticles,
} from "./deleted-articles";
import { mergeUnseenShard } from "./unseen-shard-merge";
import {
  largeFeedFilesNotice,
  sizeOverSyncLimit,
  type LargeFeedFile,
} from "../utils/sync-file-size";
import {
  createComparableFeedShardJson,
  createFeedShard,
  dropInvalidShardItems,
  getFeedShardPath,
  isHiddenFromSync,
  isShardBackedMode,
  normalizeFolderPath,
} from "./feed-storage-shard";

/**
 * Feed files read at a time. This helps where files answer side by side, as
 * they do for FeedFileReader on phones and tablets (#2093).
 */
const SHARD_READS_AT_ONCE = 8;

function storageLog(_message: string, _details?: unknown): void {}

function storageError(
  _message: string,
  _error: unknown,
  _details?: unknown,
): void {}

export interface PersistSettingsOptions {
  /**
   * Persist article state (read, starred, tags, saved, playback) only. This
   * scope never enumerates feeds for shards, deep-clones feed items, reads
   * shard files, or writes/deletes shards: Shard storage v2 writes its
   * article-state snapshot, Legacy JSON writes the `data.json` that holds the
   * state, and Shard storage v1 (whose state lives in shard content) writes
   * nothing.
   */
  scope?: "article-state";
  forceMetadata?: boolean;
  forceAllShards?: boolean;
  /**
   * The feed list was replaced wholesale (a bundle import or restore), so a
   * feed it drops is not a feed removal: its shard is deleted, but its
   * article state is kept on the unrecognized-feed horizon (issue #374).
   */
  replacesFeedList?: boolean;
  /** The same for an import that replaces the folders only (#2290). */
  replacesFolderList?: boolean;
  /** Imported article state replaces existing values, including explicit resets. */
  authoritativeArticleState?: boolean;
  /** A confirmed bundle restore invalidates prior absence evidence; rollback does not. */
  restoresArticlePresence?: boolean;
  /** A confirmed null-load install is creating its first Shard v2 feed data. */
  initializeEmptyUserState?: boolean;
  /**
   * Reject when any part of the save cannot be written, instead of skipping it
   * silently (issue #2127): with a `StorageWriteBlockedError` when nothing was
   * written yet, and any other error when part of it may have been.
   */
  requireWrite?: boolean;
  /**
   * The save belongs to the import that holds storage (see
   * `SettingsStore.holdStorageForImport`), so it does not wait for that import,
   * and does not load synced changes over what it is about to write (#2127).
   */
  withinImport?: boolean;
}

/** A save was refused before it wrote anything. */
export class StorageWriteBlockedError extends Error {
  constructor() {
    super(
      "Settings persistence is blocked while storage is read-only or settings are unavailable.",
    );
    this.name = "StorageWriteBlockedError";
  }
}

export interface FeedStorageHydrationResult {
  didChange: boolean;
  shardCount: number;
  userStateLoaded?: boolean;
}

export interface FeedStoragePersistResult {
  metadataSaved: boolean;
  shardWriteCount: number;
  shardDeleteCount: number;
  /** Feeds whose unseen synced articles this save loaded, if any (#2228). */
  mergedShardCount?: number;
}

/** A shard hydration read, kept so its baseline can be built on demand. */
export interface LoadedShard {
  raw: string;
  feedUrl: string;
}

/**
 * The baseline of a shard as hydration read it: the same text the shard held
 * on disk, with the feed URL it was loaded under, never the live articles.
 */
export function createLoadedShardBaseline(
  feedId: string,
  loaded: LoadedShard,
  stripState: boolean,
): string {
  const parsed = JSON.parse(loaded.raw) as Partial<FeedItemsShard>;
  const feed: Feed = {
    title: "",
    url: loaded.feedUrl,
    folder: "",
    feedId,
    lastUpdated: 0,
    items: dropInvalidShardItems(parsed.items ?? []),
  };
  return createComparableFeedShardJson(feed, stripState);
}

interface RemovedFeedShardBaseline {
  shardPath: string;
  comparable: string;
}

/**
 * Workflow state the owning repository keeps and the runner reads and writes
 * through `host.state`. The owner may reassign any field (for example
 * `lastPersistedShardJsonByFeedId`), so the runner always reads the current
 * value off the state object rather than holding a copy.
 */
export interface FeedStorageRunnerState {
  feedShardHealthById: Map<string, FeedShardHealth>;
  /**
   * Feeds whose shard vanished on a reload while their articles were loaded
   * (renamed or deleted outside Obsidian, #1441). The articles stay in memory
   * and a save leaves the shard alone until Repair/rebuild storage writes it.
   */
  retainedMissingFeedIds: Set<string>;
  hydratedShardGuidsByFeedId: Map<string, Set<string>>;
  lastPersistedShardJsonByFeedId: ShardBaselines;
  ownWrites: OwnWriteRecord;
  /**
   * Shards this device last wrote or read for feeds that an arriving
   * `data.json` removed, with the comparable content seen (#1444, #1422). Hydration only
   * records; the next shard-writing save deletes a shard still equal to its
   * baseline. In memory and session-scoped on purpose: an orphan that outlives
   * a restart belongs to the storage health check (#318).
   */
  removedFeedShardBaselines: Map<string, RemovedFeedShardBaseline>;
  /** The last queued write or delete of each shard path (#2204). */
  shardOperations: Map<string, Promise<void>>;
  /** The last queued removal of the whole shard folder (#2247). */
  shardFolderOperation: Promise<void>;
  lastPersistedMetadataJson: string | null;
  knownFeeds: KnownFeeds;
  lastStorageFolderPath: string | null;
  shardFolderHiddenFromSync: boolean;
  /** Bytes of each shard Obsidian Sync Standard is too small for (#2230). */
  largeShardBytesByFeedId: Map<string, number>;
}

/**
 * Collaborators and state the moved code needs, supplied by the owning
 * repository. The runner never reaches for `this`; every read and write goes
 * through this host.
 */
export interface FeedStorageRunnerHost {
  app: App;
  userState: UserStateStore;
  state: FeedStorageRunnerState;
  ensureFeedIds(settings: RssDashboardSettings): boolean;
  capturePersistedState(
    settings: RssDashboardSettings,
    loadedShards?: ReadonlyMap<string, LoadedShard>,
  ): void;
  hasNothingToRebuild(feed: Feed & { feedId: string }): boolean;
  removeShardFile(shardPath: string): Promise<boolean>;
  removeFolderIfEmpty(folderPath: string): Promise<boolean>;
  pruneEmptyParentFolders(folderPath: string): Promise<void>;
  createPersistedSettings(
    settings: RssDashboardSettings,
  ): PersistedRssDashboardSettings;
}

// ── Hydration ────────────────────────────────────────────────────────────────

/**
 * Loads every feed's articles from its shard, recording missing/corrupt shard
 * health, and applies Shard storage v2 article state from user-state.json.
 * Extracted from `FeedStorageRepository.hydrateSettings`.
 */
export async function hydrateFeedStorage(
  settings: RssDashboardSettings,
  host: FeedStorageRunnerHost,
  loadedItemsByFeedId: ReadonlyMap<string, FeedItem[]> = new Map(),
): Promise<FeedStorageHydrationResult> {
  storageLog("Hydrating settings", {
    mode: settings.storageMode,
    folder: normalizeFolderPath(settings.storageFolder),
    feedCount: settings.feeds.length,
  });
  const didAssignFeedIds = host.ensureFeedIds(settings);
  let shardCount = 0;

  host.state.shardFolderHiddenFromSync = false;
  host.state.largeShardBytesByFeedId.clear();
  if (!isShardBackedMode(settings.storageMode)) {
    host.state.feedShardHealthById.clear();
    host.state.retainedMissingFeedIds.clear();
    host.state.hydratedShardGuidsByFeedId.clear();
    host.state.ownWrites.forgetShardsIn(settings.storageFolder);
    host.state.removedFeedShardBaselines.clear();
    storageLog("Skipping shard hydration because legacy JSON mode is active");
    host.capturePersistedState(settings);
    return { didChange: didAssignFeedIds, shardCount };
  }

  // Read before the maps below are cleared and replaced: a feed that left
  // the list is forgotten there, and its baseline with it.
  const previousFeedIds = host.state.lastPersistedShardJsonByFeedId.keys();

  const feedsById = new Map<string, Feed>();
  host.state.feedShardHealthById.clear();
  host.state.retainedMissingFeedIds.clear();
  host.state.hydratedShardGuidsByFeedId.clear();
  for (const feed of settings.feeds) {
    if (feed.feedId) {
      feedsById.set(feed.feedId, feed);
    }
  }

  // Shard storage v2 only: v1 is deprecated and gets no new write logic.
  if (settings.storageMode === "vault-shards-v2") {
    recordRemovedFeedShards(settings, host, feedsById, previousFeedIds);
  } else {
    host.state.removedFeedShardBaselines.clear();
  }
  // The baselines above read the record, so hydration clears it only now.
  host.state.ownWrites.forgetShardsIn(settings.storageFolder);

  const {
    shardCount: hydratedShardCount,
    loadedShards,
    repairedFeedIds,
    didDropInvalidItems,
  } = await hydrateFeedShards(settings, host, loadedItemsByFeedId);
  shardCount = hydratedShardCount;

  host.state.shardFolderHiddenFromSync = computeShardFolderHiddenFromSync(
    settings,
    host.state.feedShardHealthById,
  );

  storageLog("Completed shard hydration", {
    didAssignFeedIds,
    shardCount,
  });

  let userStateLoaded = false;
  if (settings.storageMode === "vault-shards-v2") {
    userStateLoaded = await host.userState.applyToFeeds(settings);
  }

  host.capturePersistedState(settings, loadedShards);
  // The on-disk shard still holds the dropped entries; leave its baseline
  // empty so the next save sees a difference and rewrites it.
  for (const feedId of repairedFeedIds) {
    host.state.lastPersistedShardJsonByFeedId.delete(feedId);
  }
  return {
    didChange: didAssignFeedIds || didDropInvalidItems,
    shardCount,
    userStateLoaded,
  };
}

/**
 * Notes the shard of each feed an arriving feed list dropped, with the
 * comparable content the Own write record holds for it (what this device last
 * wrote or read), so a later save can tell an untouched shard
 * from one another device changed. Deletes nothing.
 */
function recordRemovedFeedShards(
  settings: RssDashboardSettings,
  host: FeedStorageRunnerHost,
  feedsById: ReadonlyMap<string, Feed>,
  previousFeedIds: readonly string[],
): void {
  const baselines = host.state.removedFeedShardBaselines;
  for (const feedId of feedsById.keys()) {
    baselines.delete(feedId);
  }
  for (const feedId of previousFeedIds) {
    if (feedsById.has(feedId)) {
      continue;
    }
    const shardPath = getFeedShardPath(settings.storageFolder, feedId);
    const comparable = host.state.ownWrites.comparableOf(shardPath);
    if (comparable !== undefined) {
      baselines.set(feedId, { shardPath, comparable });
    }
  }
}

interface HydratedShardResult {
  hydrated: boolean;
  droppedCount: number;
  raw?: string;
}

/**
 * Reads up to SHARD_READS_AT_ONCE feeds at a time and returns the results in
 * feed order. If a read rejects, no new one starts, and the error is thrown
 * once the running ones have ended, so none changes a feed afterwards.
 */
async function readFeedsTogether<T>(
  feeds: readonly Feed[],
  read: (feed: Feed) => Promise<T>,
): Promise<{ feed: Feed; result: T }[]> {
  const slots = new ConcurrencySemaphore(SHARD_READS_AT_ONCE);
  let hasFailed = false;
  const reads = feeds.map(async (feed) => {
    await slots.acquire();
    try {
      if (hasFailed) throw new Error("An earlier feed file stopped the load");
      return { feed, result: await read(feed) };
    } catch (error) {
      hasFailed = true;
      throw error;
    } finally {
      slots.release();
    }
  });
  await Promise.allSettled(reads);
  // Rejects with the first failed feed's error: later ones never started.
  return Promise.all(reads);
}

async function hydrateFeedShards(
  settings: RssDashboardSettings,
  host: FeedStorageRunnerHost,
  loadedItemsByFeedId: ReadonlyMap<string, FeedItem[]>,
): Promise<{
  shardCount: number;
  loadedShards: Map<string, LoadedShard>;
  repairedFeedIds: Set<string>;
  didDropInvalidItems: boolean;
}> {
  let shardCount = 0;
  const loadedShards = new Map<string, LoadedShard>();
  let didDropInvalidItems = false;
  const repairedFeedIds = new Set<string>();
  // A copy: a feed added while the shards load has none to read yet (#2227).
  const files = new FeedFileReader(host.app.vault.adapter);
  const reads = await readFeedsTogether([...settings.feeds], (feed) =>
    hydrateFeedShard(feed, settings, host, loadedItemsByFeedId, files),
  );
  for (const { feed, result } of reads) {
    if (result.hydrated) {
      shardCount += 1;
      if (feed.feedId && result.raw !== undefined) {
        loadedShards.set(feed.feedId, { raw: result.raw, feedUrl: feed.url });
      }
    }
    if (noteDroppedShardItems(feed, result.droppedCount, repairedFeedIds)) {
      didDropInvalidItems = true;
    }
  }
  return { shardCount, loadedShards, repairedFeedIds, didDropInvalidItems };
}

/** The file's stamp, or undefined when it cannot be taken. */
async function readFileStamp(
  app: App,
  path: string,
): Promise<FileStamp | undefined> {
  try {
    const stat = await app.vault.adapter.stat(path);
    return stat ? { mtime: stat.mtime, size: stat.size } : undefined;
  } catch {
    // Without a stamp the watcher compares the content instead.
    return undefined;
  }
}

function parseShardOf(
  feed: Feed,
  text: string,
): Partial<FeedItemsShard> & Pick<FeedItemsShard, "items"> {
  const { items, ...rest } = (JSON.parse(text) ??
    {}) as Partial<FeedItemsShard>;
  if (rest.feedId !== feed.feedId || !Array.isArray(items)) {
    throw new Error("Invalid shard data");
  }
  return { ...rest, items };
}

async function hydrateFeedShard(
  feed: Feed,
  settings: RssDashboardSettings,
  host: FeedStorageRunnerHost,
  loadedItemsByFeedId: ReadonlyMap<string, FeedItem[]>,
  files: FeedFileReader,
): Promise<HydratedShardResult> {
  if (feed.feedId) {
    host.state.hydratedShardGuidsByFeedId.delete(feed.feedId);
  }
  const shardPath = getFeedShardPath(settings.storageFolder, feed.feedId ?? "");
  const stamp = await readFileStamp(host.app, shardPath);
  // A stamp proves that the file is there, which saves a second slow call.
  const shardExists =
    stamp !== undefined || (await host.app.vault.adapter.exists(shardPath));
  if (!shardExists) {
    host.state.ownWrites.forget(shardPath);
    if (feed.feedId) host.state.feedShardHealthById.set(feed.feedId, "missing");
    // A reload that loses the shard keeps the articles already on screen.
    const loadedItems = feed.feedId
      ? loadedItemsByFeedId.get(feed.feedId)
      : undefined;
    if (feed.feedId && loadedItems && loadedItems.length > 0) {
      feed.items = loadedItems;
      host.state.retainedMissingFeedIds.add(feed.feedId);
    }
    storageLog("Shard file not found during hydration", {
      feedId: feed.feedId,
      title: feed.title,
      shardPath,
    });
    return { hydrated: false, droppedCount: 0 };
  }

  try {
    const { raw, parsed } = await files.read(shardPath, (text) =>
      parseShardOf(feed, text),
    );

    // A hand-edited or damaged shard can hold nullish entries; drop them
    // before any `.guid` access and report the repair so the load saves it.
    const validItems = dropInvalidShardItems(parsed.items);
    const droppedCount = parsed.items.length - validItems.length;
    feed.items = validItems;
    if (feed.feedId) {
      host.state.feedShardHealthById.delete(feed.feedId);
      host.state.hydratedShardGuidsByFeedId.set(
        feed.feedId,
        new Set(feed.items.map((item) => item.guid)),
      );
    }
    host.state.ownWrites.recordRead(shardPath, raw, stamp);
    noteShardSize(feed, raw, settings.storageFolder, host);
    storageLog("Hydrated feed from shard", {
      feedId: feed.feedId,
      title: feed.title,
      shardPath,
      itemCount: feed.items.length,
    });
    return { hydrated: true, droppedCount, raw };
  } catch (error) {
    host.state.ownWrites.forget(shardPath);
    if (feed.feedId) host.state.feedShardHealthById.set(feed.feedId, "corrupt");
    storageError("Failed to hydrate feed shard", error, {
      feedId: feed.feedId,
      title: feed.title,
      shardPath,
    });
    feed.items = Array.isArray(feed.items) ? feed.items : [];
    new Notice(
      `RSS Dashboard: Failed to read shard for "${feed.title}". ${
        error instanceof Error ? error.message : "Unknown error"
      }`,
    );
    return { hydrated: false, droppedCount: 0 };
  }
}

/**
 * Records whether the shard is over the Obsidian Sync Standard limit. A hidden
 * folder never syncs, so its shards are not recorded. A shard that was not over
 * the limit before is also added to `newLargeFiles`.
 */
function noteShardSize(
  feed: Feed,
  shardText: string,
  storageFolder: string,
  host: FeedStorageRunnerHost,
  newLargeFiles?: LargeFeedFile[],
): void {
  if (!feed.feedId) return;
  const largeShards = host.state.largeShardBytesByFeedId;
  const bytes = isHiddenFromSync(storageFolder)
    ? null
    : sizeOverSyncLimit(shardText);
  if (bytes === null) {
    largeShards.delete(feed.feedId);
    return;
  }
  if (!largeShards.has(feed.feedId)) {
    newLargeFiles?.push({ title: feed.title, bytes });
  }
  largeShards.set(feed.feedId, bytes);
}

/** Logs and records a shard repair; returns whether anything was dropped. */
function noteDroppedShardItems(
  feed: Feed,
  droppedCount: number,
  repairedFeedIds: Set<string>,
): boolean {
  if (droppedCount === 0) return false;
  if (feed.feedId) repairedFeedIds.add(feed.feedId);
  storageLog("Dropped invalid items from feed shard", {
    feedId: feed.feedId,
    title: feed.title,
    droppedCount,
  });
  return true;
}

function computeShardFolderHiddenFromSync(
  settings: RssDashboardSettings,
  feedShardHealthById: Map<string, FeedShardHealth>,
): boolean {
  const feedsWithIds = settings.feeds.filter((feed) => Boolean(feed.feedId));
  return (
    feedsWithIds.length > 0 &&
    isHiddenFromSync(settings.storageFolder) &&
    feedsWithIds.every(
      (feed) => feedShardHealthById.get(feed.feedId ?? "") === "missing",
    )
  );
}

// ── Persistence ──────────────────────────────────────────────────────────────

/**
 * Writes changed feed shards, deletes removed feeds' shards, saves the shard
 * metadata, and (in Shard storage v2) saves user-state.json. Extracted from
 * `FeedStorageRepository.persistSettings`.
 */
export async function persistFeedStorage(
  settings: RssDashboardSettings,
  saveData: (data: unknown) => Promise<void>,
  options: PersistSettingsOptions,
  host: FeedStorageRunnerHost,
): Promise<FeedStoragePersistResult> {
  if (settings.storageMode !== "vault-shards-v2") {
    if (options.requireWrite) throw new StorageWriteBlockedError();
    storageLog("Skipped write for retired storage mode", {
      mode: settings.storageMode,
    });
    return {
      metadataSaved: false,
      shardWriteCount: 0,
      shardDeleteCount: 0,
    };
  }
  if (
    options.requireWrite &&
    !(await host.userState.isSnapshotWritable(settings))
  ) {
    throw new StorageWriteBlockedError();
  }
  host.ensureFeedIds(settings);
  if (options.scope === "article-state") {
    return persistArticleState(settings, host);
  }
  storageLog("Persisting settings", {
    mode: settings.storageMode,
    folder: normalizeFolderPath(settings.storageFolder),
    feedCount: settings.feeds.length,
    forceMetadata: Boolean(options.forceMetadata),
    forceAllShards: Boolean(options.forceAllShards),
  });

  const normalizedStorageFolder = normalizeFolderPath(settings.storageFolder);
  const storageFolderChanged =
    host.state.lastStorageFolderPath !== null &&
    host.state.lastStorageFolderPath !== normalizedStorageFolder;
  const forceAllShards = Boolean(
    options.forceAllShards || storageFolderChanged,
  );

  if (storageFolderChanged) {
    storageLog("Storage folder changed; forcing shard rewrite", {
      previousFolder: host.state.lastStorageFolderPath,
      nextFolder: normalizedStorageFolder,
    });
  }

  await ensureStorageFolderExists(host.app, normalizedStorageFolder);

  if (options.restoresArticlePresence) restoreHeldArticles(settings);
  else dropDeletedArticles(settings);

  const shardContext: FeedShardWriteContext = {
    settings,
    mergedFeedIds: new Set(),
    newLargeFiles: [],
    storageFolder: normalizedStorageFolder,
    forceAllShards,
    storageFolderChanged,
    isV2: true,
  };
  const { mergedFeedIds } = shardContext;
  const { changed, unchanged } = splitByShardChange(shardContext, host);
  let shardWriteCount = await writeFeedShards(changed, shardContext, host);

  if (storageFolderChanged && host.state.lastStorageFolderPath) {
    // Once every shard has moved out, drop the emptied folder and any
    // parent the move left empty.
    if (await host.removeFolderIfEmpty(host.state.lastStorageFolderPath)) {
      await host.pruneEmptyParentFolders(host.state.lastStorageFolderPath);
    }
  }

  let shardDeleteCount = await deleteRemovedFeedShards(
    normalizedStorageFolder,
    settings,
    Boolean(options.replacesFeedList),
    host,
  );
  shardDeleteCount += await deleteOrphanShardsOnRemovalArrival(settings, host);

  const { knownFeeds } = host.state;
  // What a replaced list leaves out was not deleted by the user (#2259).
  recordFeedRemovals(settings, {
    ...knownFeeds,
    ...(options.replacesFeedList && { feedIds: [] }),
    ...((options.replacesFeedList || options.replacesFolderList) && {
      folders: new Map(),
    }),
  });
  // Before the write, which can take in feeds from a file it has not loaded.
  host.state.knownFeeds = knownFeedsOf(settings);
  const persistedSettings = host.createPersistedSettings(settings);
  const metadataJson = JSON.stringify(persistedSettings, null, 2);
  const shouldSaveMetadata =
    options.forceMetadata ||
    host.state.lastPersistedMetadataJson !== metadataJson;

  if (shouldSaveMetadata) {
    await saveData(withSyncNonce(persistedSettings));
    host.state.lastPersistedMetadataJson = metadataJson;
    storageLog("Saved shard metadata to data.json", {
      feedCount: persistedSettings.feeds.length,
    });
  }

  await host.userState.save(settings, {
    authoritativeLoadedState: options.authoritativeArticleState,
    restoresArticlePresence: options.restoresArticlePresence,
    initializeEmptySnapshot: options.initializeEmptyUserState,
    requireWrite: options.requireWrite,
  });

  host.state.lastStorageFolderPath = normalizedStorageFolder;
  // Last: with many feeds this takes seconds on a tablet, and a changed setting
  // must be on disk before the user closes Obsidian (#2418).
  const damaged = await findDamagedShards(unchanged, shardContext, host);
  shardWriteCount += await writeFeedShards(damaged, shardContext, host);
  storageLog("Finished persisting settings", {
    metadataSaved: shouldSaveMetadata,
    shardWriteCount,
    shardDeleteCount,
  });

  return {
    metadataSaved: shouldSaveMetadata,
    shardWriteCount,
    shardDeleteCount,
    ...(mergedFeedIds.size > 0 ? { mergedShardCount: mergedFeedIds.size } : {}),
  };
}

/**
 * Writes only the snapshot that holds article state. Shard-backed feeds are
 * not visited at all, so a read, star, tag, saved, or playback change does not
 * wait on feed content (issue #1384).
 */
async function persistArticleState(
  settings: RssDashboardSettings,
  host: FeedStorageRunnerHost,
): Promise<FeedStoragePersistResult> {
  await host.userState.save(settings);
  storageLog("Saved article state to user-state.json");
  return { metadataSaved: false, shardWriteCount: 0, shardDeleteCount: 0 };
}

const LARGE_FILE_NOTICE_MS = 15000;

interface FeedShardWriteContext {
  settings: RssDashboardSettings;
  /** Filled with the feeds whose unseen synced articles this save loaded. */
  mergedFeedIds: Set<string>;
  /** Filled with the feeds whose shard this save took over the Sync limit. */
  newLargeFiles: LargeFeedFile[];
  storageFolder: string;
  forceAllShards: boolean;
  storageFolderChanged: boolean;
  isV2: boolean;
}

type StoredFeed = Feed & { feedId: string };

/** Splits the feeds by whether their articles differ from the last save. */
function splitByShardChange(
  context: FeedShardWriteContext,
  host: FeedStorageRunnerHost,
): {
  changed: StoredFeed[];
  unchanged: StoredFeed[];
} {
  const changed: StoredFeed[] = [];
  const unchanged: StoredFeed[] = [];
  for (const feed of context.settings.feeds) {
    if (!feed.feedId) continue;
    const isUnchanged =
      !context.forceAllShards &&
      host.state.lastPersistedShardJsonByFeedId.get(feed.feedId) ===
        createComparableFeedShardJson(feed, context.isV2);
    (isUnchanged ? unchanged : changed).push(feed as StoredFeed);
  }
  return { changed, unchanged };
}

/** The feeds whose articles did not change, but whose file is gone or broken. */
async function findDamagedShards(
  feeds: readonly StoredFeed[],
  context: FeedShardWriteContext,
  host: FeedStorageRunnerHost,
): Promise<StoredFeed[]> {
  const damaged: StoredFeed[] = [];
  for (const feed of feeds) {
    const shardPath = getFeedShardPath(context.storageFolder, feed.feedId);
    const { needsWrite } = await runShardOperation(shardPath, host, () =>
      getShardWriteDecision(host.app, shardPath, false, feed.feedId),
    );
    if (needsWrite) damaged.push(feed);
  }
  // The settings are saved by now, so a feed can have been deleted meanwhile.
  return damaged.filter((feed) => context.settings.feeds.includes(feed));
}

/** Returns how many files it wrote. */
async function writeFeedShards(
  feeds: readonly StoredFeed[],
  context: FeedShardWriteContext,
  host: FeedStorageRunnerHost,
): Promise<number> {
  let shardWriteCount = 0;
  context.newLargeFiles = [];
  try {
    for (const feed of feeds) {
      if (await writeFeedShard(feed, context, host)) shardWriteCount += 1;
    }
  } finally {
    // Also when a later feed fails: these files are written and marked.
    if (context.newLargeFiles.length > 0) {
      new Notice(
        largeFeedFilesNotice(context.newLargeFiles),
        LARGE_FILE_NOTICE_MS,
      );
    }
  }
  return shardWriteCount;
}

/**
 * Runs the writes and deletes of one shard path one after the other. A write
 * reads the file back and restores the previous contents when they differ, so
 * an overlapping save would look like a failed write and be undone (#2204).
 */
function runShardOperation<T>(
  shardPath: string,
  host: FeedStorageRunnerHost,
  operation: () => Promise<T>,
): Promise<T> {
  const operations = host.state.shardOperations;
  const run = Promise.all([
    operations.get(shardPath),
    host.state.shardFolderOperation,
  ]).then(operation);
  const settled = run
    .then(
      () => undefined,
      () => undefined,
    )
    .then(() => {
      if (operations.get(shardPath) === settled) operations.delete(shardPath);
    });
  operations.set(shardPath, settled);
  return run;
}

/**
 * Runs an operation on the whole shard folder once every queued shard operation
 * finished. Shard operations queued after it wait for it.
 */
function runShardFolderOperation<T>(
  host: FeedStorageRunnerHost,
  operation: () => Promise<T>,
): Promise<T> {
  const run = Promise.all([
    host.state.shardFolderOperation,
    ...host.state.shardOperations.values(),
  ]).then(operation);
  host.state.shardFolderOperation = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** Writes the feed's articles as they are once earlier saves of it finished. */
function writeFeedShard(
  feed: Feed & { feedId: string },
  context: FeedShardWriteContext,
  host: FeedStorageRunnerHost,
): Promise<boolean> {
  const shardPath = getFeedShardPath(context.storageFolder, feed.feedId);
  return runShardOperation(shardPath, host, () =>
    writeFeedShardNow(feed, shardPath, context, host),
  );
}

async function writeFeedShardNow(
  feed: Feed & { feedId: string },
  shardPath: string,
  context: FeedShardWriteContext,
  host: FeedStorageRunnerHost,
): Promise<boolean> {
  // Also leaves the shard in a previous storage folder in place: it may
  // be the only copy of this feed's articles.
  if (host.hasNothingToRebuild(feed)) {
    storageLog("Skipped writing empty shard for unloaded feed", {
      feedId: feed.feedId,
      title: feed.title,
    });
    return false;
  }

  // Only a full rewrite (Repair/rebuild storage) recreates a shard that
  // vanished while its articles were loaded: it may be a rename in flight.
  if (
    host.state.retainedMissingFeedIds.has(feed.feedId) &&
    !context.forceAllShards
  ) {
    storageLog("Skipped writing shard for feed whose shard went missing", {
      feedId: feed.feedId,
      title: feed.title,
    });
    return false;
  }

  let currentComparableJson = createComparableFeedShardJson(feed, context.isV2);
  const previousJson = host.state.lastPersistedShardJsonByFeedId.get(
    feed.feedId,
  );

  const shardWriteDecision = await getShardWriteDecision(
    host.app,
    shardPath,
    context.forceAllShards || previousJson !== currentComparableJson,
    feed.feedId,
  );

  if (shardWriteDecision.needsWrite) {
    const hadPreviousShard = await host.app.vault.adapter.exists(shardPath);
    const previousShard = hadPreviousShard
      ? await host.app.vault.adapter.read(shardPath)
      : null;
    if (await loadUnseenShard(feed, shardPath, previousShard, context, host)) {
      currentComparableJson = createComparableFeedShardJson(feed, context.isV2);
    }
    const shardJson = JSON.stringify(
      createFeedShard(feed, context.isV2),
      null,
      2,
    );
    const rollbackOwnWrite = host.state.ownWrites.recordPendingWrite(
      shardPath,
      shardJson,
    );
    try {
      await host.app.vault.adapter.write(shardPath, shardJson);
      if (context.isV2) {
        const persistedComparableJson = comparableFromText(
          await host.app.vault.adapter.read(shardPath),
        );
        if (
          persistedComparableJson === null ||
          persistedComparableJson !== comparableFromText(shardJson)
        ) {
          throw new Error("Feed shard write could not be verified.");
        }
      }
    } catch (error) {
      rollbackOwnWrite();
      try {
        await restorePreviousShard(shardPath, previousShard, host);
      } catch (restoreError) {
        const restoreMessage =
          restoreError instanceof Error
            ? restoreError.message
            : "Unknown error";
        throw new Error(
          `Feed shard write failed and its previous contents could not be restored: ${restoreMessage}`,
        );
      }
      throw error;
    }
    host.state.lastPersistedShardJsonByFeedId.set(
      feed.feedId,
      currentComparableJson,
    );
    noteShardSize(
      feed,
      shardJson,
      context.storageFolder,
      host,
      context.newLargeFiles,
    );
    const recoveredHealth =
      shardWriteDecision.recoveredHealth ??
      host.state.feedShardHealthById.get(feed.feedId);
    host.state.retainedMissingFeedIds.delete(feed.feedId);
    if (recoveredHealth === "missing" || recoveredHealth === "corrupt") {
      host.state.feedShardHealthById.set(feed.feedId, "rebuilt");
      // A feed has articles again, so the folder is no longer wholly
      // unsynced; per-feed warnings cover the feeds still missing.
      host.state.shardFolderHiddenFromSync = false;
    }
    storageLog("Wrote feed shard", {
      feedId: feed.feedId,
      title: feed.title,
      shardPath,
      itemCount: feed.items.length,
    });
  }

  if (context.storageFolderChanged && host.state.lastStorageFolderPath) {
    const previousShardPath = getFeedShardPath(
      host.state.lastStorageFolderPath,
      feed.feedId,
    );
    if (await host.removeShardFile(previousShardPath)) {
      storageLog("Deleted shard from previous storage folder", {
        feedId: feed.feedId,
        previousShardPath,
      });
    }
  }

  return shardWriteDecision.needsWrite;
}

/**
 * Loads a synced shard change the feed's pending reload has not read yet, so
 * the write that follows keeps it (#2228). The Own write record says what this
 * device last had; without one there is nothing to compare, and the shard is
 * written as before. Returns whether the feed's articles were merged.
 */
async function loadUnseenShard(
  feed: Feed & { feedId: string },
  shardPath: string,
  shardOnDisk: string | null,
  context: FeedShardWriteContext,
  host: FeedStorageRunnerHost,
): Promise<boolean> {
  if (!context.isV2 || shardOnDisk === null) return false;
  const baseline = host.state.ownWrites.comparableOf(shardPath);
  if (baseline === undefined) return false;
  if (comparableFromText(shardOnDisk) === baseline) return false;
  const merged = mergeUnseenShard(feed, baseline, shardOnDisk);
  if (merged === null) return false;
  const { deletedArticles } = context.settings;
  feed.items = withoutDeletedArticles(deletedArticles, feed, feed.items);
  const added = withoutDeletedArticles(deletedArticles, feed, merged);
  context.mergedFeedIds.add(feed.feedId);
  storageLog("Merged a synced shard change before saving", {
    feedId: feed.feedId,
    addedCount: added.length,
  });
  if (added.length > 0) {
    const guids = host.state.hydratedShardGuidsByFeedId.get(feed.feedId);
    for (const item of added) guids?.add(item.guid);
    await host.userState.applyToFeed(context.settings, {
      ...feed,
      items: added,
    });
  }
  return true;
}

async function restorePreviousShard(
  shardPath: string,
  previousShard: string | null,
  host: FeedStorageRunnerHost,
): Promise<void> {
  if (previousShard !== null) {
    await host.app.vault.adapter.write(shardPath, previousShard);
    if ((await host.app.vault.adapter.read(shardPath)) !== previousShard) {
      throw new Error("Restored shard did not match its saved contents.");
    }
    return;
  }

  if (await host.app.vault.adapter.exists(shardPath)) {
    await host.removeShardFile(shardPath);
  }
  if (await host.app.vault.adapter.exists(shardPath)) {
    throw new Error("Failed to remove the uncommitted shard.");
  }
}

/**
 * Asked at the moment of deciding: saves can overlap, so a feed added while
 * this one was writing may already have its file from a later save.
 */
function isListedFeed(settings: RssDashboardSettings, feedId: string): boolean {
  return settings.feeds.some((feed) => feed.feedId === feedId);
}

async function deleteRemovedFeedShards(
  normalizedStorageFolder: string,
  settings: RssDashboardSettings,
  replacesFeedList: boolean,
  host: FeedStorageRunnerHost,
): Promise<number> {
  let shardDeleteCount = 0;
  const removedFeedIds = host.state.lastPersistedShardJsonByFeedId
    .keys()
    .filter((feedId) => !isListedFeed(settings, feedId));
  const folderTrashed =
    Platform.isMobile &&
    !settings.feeds.some((feed) => feed.feedId) &&
    removedFeedIds.length > 1 &&
    (await runShardFolderOperation(host, () =>
      trashShardFolder(normalizedStorageFolder, settings, removedFeedIds, host),
    ));
  for (const previousFeedId of removedFeedIds) {
    const shardPath = getFeedShardPath(normalizedStorageFolder, previousFeedId);
    const removed = await runShardOperation(shardPath, host, async () => {
      // Added back while an earlier file was removed or this one was waited for.
      if (!folderTrashed && isListedFeed(settings, previousFeedId)) {
        return false;
      }
      if (!folderTrashed && (await host.removeShardFile(shardPath))) {
        storageLog("Deleted shard for removed feed", {
          feedId: previousFeedId,
          shardPath,
        });
      }
      host.state.lastPersistedShardJsonByFeedId.delete(previousFeedId);
      host.state.largeShardBytesByFeedId.delete(previousFeedId);
      host.state.ownWrites.forget(shardPath);
      return true;
    });
    if (!removed) continue;
    if (!replacesFeedList) {
      host.userState.markFeedRemoved(previousFeedId);
    }
    shardDeleteCount += 1;
  }
  return shardDeleteCount;
}

/**
 * Moves the shard folder to the trash in one step and creates it again. With
 * every feed gone this replaces one trash call for each shard, which Obsidian
 * runs one after another and which takes about a second each on Android
 * (#2247). On desktop those calls are fast, so it keeps them. Only a folder that holds nothing but the removed feeds' shards goes:
 * otherwise nothing is touched and the shards are removed one at a time.
 */
async function trashShardFolder(
  storageFolder: string,
  settings: RssDashboardSettings,
  removedFeedIds: readonly string[],
  host: FeedStorageRunnerHost,
): Promise<boolean> {
  const { vault, fileManager } = host.app;
  const folder = storageFolder
    ? vault.getAbstractFileByPath(storageFolder)
    : null;
  if (!(folder instanceof TFolder)) return false;

  const shardPaths = new Set(
    removedFeedIds.map((feedId) => getFeedShardPath(storageFolder, feedId)),
  );
  // Obsidian indexes JSON files only with "Detect all file extensions" on.
  // Other shards are removed by path, which is fast already.
  const isIndexed = (path: string) =>
    vault.getAbstractFileByPath(path) !== null;
  if (![...shardPaths].some(isIndexed)) return false;
  try {
    // The adapter also lists the hidden files that the vault index leaves out.
    const { files, folders } = await vault.adapter.list(storageFolder);
    if (folders.length > 0 || !files.every((file) => shardPaths.has(file))) {
      return false;
    }
    // A feed added since would have its file in the folder.
    if (settings.feeds.some((feed) => feed.feedId)) return false;
    await fileManager.trashFile(folder);
    // Obsidian can report a failed move with a notice instead of an error.
    if (await vault.adapter.exists(storageFolder)) return false;
  } catch (error) {
    storageError("Failed to trash the shard folder", error, { storageFolder });
    return false;
  }
  try {
    await ensureStorageFolderExists(host.app, storageFolder);
  } catch (error) {
    // Every save creates the folder when it is missing.
    storageError("Failed to create the shard folder again", error, {
      storageFolder,
    });
  }
  return true;
}

/**
 * Removal-arrival cleanup (#1444): deletes the shard of a feed that an
 * arriving `data.json` removed, but only while the file still holds exactly
 * what this device last wrote or read. A changed, missing, or unreadable file
 * is left alone; it is an unrecognized shard for the health check (#318).
 */
async function deleteOrphanShardsOnRemovalArrival(
  settings: RssDashboardSettings,
  host: FeedStorageRunnerHost,
): Promise<number> {
  let shardDeleteCount = 0;
  const baselines = host.state.removedFeedShardBaselines;
  for (const [feedId, baseline] of [...baselines]) {
    baselines.delete(feedId);
    if (isListedFeed(settings, feedId)) {
      continue;
    }
    try {
      if (!(await host.app.vault.adapter.exists(baseline.shardPath))) {
        continue;
      }
      const raw = await host.app.vault.adapter.read(baseline.shardPath);
      if (comparableFromText(raw) !== baseline.comparable) {
        storageLog("Kept changed shard for removed feed", { feedId });
        continue;
      }
      if (await host.removeShardFile(baseline.shardPath)) {
        host.state.lastPersistedShardJsonByFeedId.delete(feedId);
        shardDeleteCount += 1;
      }
    } catch (error) {
      storageLog("Could not clean up shard for removed feed", {
        feedId,
        error,
      });
    }
  }
  return shardDeleteCount;
}

async function ensureStorageFolderExists(
  app: App,
  storageFolder: string,
): Promise<void> {
  const normalizedFolder = normalizeFolderPath(storageFolder);
  if (!normalizedFolder) {
    return;
  }

  const existing = app.vault.getAbstractFileByPath(normalizedFolder);
  if (existing instanceof TFolder) {
    storageLog("Storage folder already exists", { folder: normalizedFolder });
    return;
  }

  if (existing instanceof TFile) {
    throw new Error(
      `Storage path points to a file, not a folder: ${normalizedFolder}`,
    );
  }

  try {
    await app.vault.createFolder(normalizedFolder);
  } catch (error) {
    const resolved = app.vault.getAbstractFileByPath(normalizedFolder);
    if (resolved instanceof TFolder) {
      storageLog("Storage folder became available after createFolder error", {
        folder: normalizedFolder,
      });
      return;
    }

    if (await app.vault.adapter.exists(normalizedFolder)) {
      storageLog("Storage folder exists on adapter after createFolder error", {
        folder: normalizedFolder,
      });
      return;
    }

    throw error;
  }

  const created = app.vault.getAbstractFileByPath(normalizedFolder);
  if (!(created instanceof TFolder)) {
    if (await app.vault.adapter.exists(normalizedFolder)) {
      storageLog("Storage folder exists on adapter after creation", {
        folder: normalizedFolder,
      });
      return;
    }

    throw new Error(`Failed to create storage folder: ${normalizedFolder}`);
  }

  storageLog("Created storage folder", { folder: normalizedFolder });
}

async function getShardWriteDecision(
  app: App,
  shardPath: string,
  alreadyChanged: boolean,
  feedId: string,
): Promise<{
  needsWrite: boolean;
  recoveredHealth: "missing" | "corrupt" | null;
}> {
  if (alreadyChanged) {
    return { needsWrite: true, recoveredHealth: null };
  }

  if (!(await app.vault.adapter.exists(shardPath))) {
    return { needsWrite: true, recoveredHealth: "missing" };
  }

  try {
    const parsed = JSON.parse(await app.vault.adapter.read(shardPath)) as {
      updatedAt?: unknown;
      feedId?: unknown;
      items?: unknown;
    };
    if (parsed.feedId !== feedId || !Array.isArray(parsed.items)) {
      return { needsWrite: true, recoveredHealth: "corrupt" };
    }
    // A valid shard whose content differs while this device's copy of the
    // feed is unchanged was written elsewhere, typically by another device
    // through sync. Rewriting it would replace newer data with this
    // device's stale copy.
    return { needsWrite: false, recoveredHealth: null };
  } catch {
    return { needsWrite: true, recoveredHealth: "corrupt" };
  }
}
