import {
  type App,
  type EventRef,
  Notice,
  type PluginManifest,
  TFolder,
  normalizePath,
} from "obsidian";
import {
  DEFAULT_METADATA_FOLDER,
  resolveMetadataFolder,
} from "./storage-defaults";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type Folder,
  type RssDashboardSettings,
  type SettingsLoadIssue,
} from "../types/types";
import {
  dedupeAndNormalizeFeedItems,
  loadAndNormalizeSettings,
} from "../utils/settings-loader";
import type { AutoBackupCoordinator } from "./auto-backup-coordinator";
import type {
  FeedStorageRepository,
  PersistSettingsOptions,
} from "./feed-storage-repository";
import { StorageWriteBlockedError } from "./feed-storage-runner";
import type { FeedRefreshScheduler } from "./feed-refresh-scheduler";
import type { SavedArticleAssociationUpdate } from "./saved-article-association-service";
import type { UserStateJournalChange } from "./user-state-journal";
import type { UserStateRestoreSource } from "./user-state-store";
import {
  ensureMetadataFolderExists,
  getMetadataPath,
  loadMetadata,
} from "./metadata-location";
import {
  isInsidePluginFolder,
  resolveDevicePluginPath,
  resolvePluginDir,
} from "../utils/plugin-folder";
import { comparableSnapshotJson } from "./storage-json";
import {
  ownWriteKey,
  type FileStamp,
  type OwnWriteRecord,
} from "./own-write-record";
import {
  groupsKeptFromMemory,
  isFeedDeletedHere,
  isDeleteSpent,
  mergeSettingsAgainstAncestor,
  mergeSettingsGroups,
  type SettingsAncestor,
} from "./settings-group-merge";
import {
  type KnownFeeds,
  knownFeedsOf,
  mergeFeedRemovals,
  recordedFeedIds,
  recordFeedRemovals,
  removalTimes,
  removedFeedIds,
  restoreFeeds,
} from "./feed-removals";
import {
  folderCreationTimes,
  isDeletedFolderPath,
  withoutDeletedFolders,
} from "./folder-removals";
import { SettingsAncestorStore } from "./settings-ancestor";
import {
  findEditsDuringLoad,
  mergeOverLiveSettings,
} from "./settings-load-edits";
import {
  getFeedShardPath,
  isShardBackedMode,
  normalizeFolderPath,
} from "./feed-storage-shard";
import { collapseDuplicateFeedIds } from "../utils/collapse-duplicate-feed-ids";
import { isDeprecatedStorageMode } from "../utils/storage-deprecation-prompt";
import { dropDeletedArticles } from "./deleted-articles";
import {
  joinDeletedArticlesCopy,
  saveDeletedArticlesCopy,
} from "./deleted-articles-copy";
import { joinQueueCopy, saveQueueCopy } from "./playback-queue-copy";

function storageLog(_message: string, _details?: unknown): void {}

function storageError(
  _message: string,
  _error: unknown,
  _details?: unknown,
): void {}

/**
 * How long a queued article-state change waits for the next one before it is
 * written. The window starts at the first change and is not restarted by
 * later ones, so continuous playback still gets a flush every window.
 */
const ARTICLE_STATE_FLUSH_WINDOW_MS = 2_000;

/**
 * Queued changes that force a flush before the window ends, so a long burst is
 * not held in memory indefinitely.
 */
const ARTICLE_STATE_FLUSH_THRESHOLD = 25;

/**
 * How long playback-progress journal records are coalesced by article. Progress
 * events arrive several times a second; journaling each one would add a write
 * path per event (#1380). The snapshot write keeps its own, longer window.
 */
const PLAYBACK_JOURNAL_WINDOW_MS = 500;

/**
 * Serializes settings for the "did loading change anything" comparison,
 * leaving out each feed's articles. In shard storage `data.json` holds no
 * articles and loading fills them in from the shards, so counting them would
 * make every load look changed. Shard changes and merged duplicate articles
 * are reported separately by `hydrateSettings` and `dedupeAndNormalizeFeedItems`.
 */
function serializeWithoutArticles(settings: RssDashboardSettings): string {
  return JSON.stringify({
    ...settings,
    feeds: (settings.feeds ?? []).map((feed) => ({ ...feed, items: [] })),
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** What a reload needs from before it replaces memory (ADR 0036). */
interface SettingsBeforeReload {
  /** The settings object the load is about to replace. */
  memory: RssDashboardSettings;
  /** Comparable content of the settings file this device last wrote or loaded. */
  fileComparable: string | null;
  /** Where that file is, so a moved metadata folder is not read as a delivery. */
  filePath: string | null;
  /** Articles in memory before the load, for a feed the file lacks. */
  itemsBefore: Map<string, FeedItem[]>;
  /**
   * The ancestor from before the load: a save inside the load writes the
   * delivered values, which must not count as written here (#2237).
   */
  ancestor: SettingsAncestor | null;
  /** To tell a feed the user deleted and no save noted yet (#2259). */
  knownFeeds: KnownFeeds;
}

export interface SettingsStoreOptions {
  /** Never changes. */
  manifest: PluginManifest;
  /** Built first in the plugin constructor. */
  feedStorageRepository: FeedStorageRepository;
  autoBackupCoordinator: AutoBackupCoordinator;
  /** Returns the live settings object; the store never holds its own copy. */
  getSettings: () => RssDashboardSettings;
  /** The plugin owns the settings reference; a load reassigns it. */
  setSettings: (settings: RssDashboardSettings) => void;
  loadData: () => Promise<unknown>;
  saveData: (data: unknown) => Promise<void>;
  /** The watcher's reload goes through the plugin facade. */
  loadSettings: () => Promise<void>;
  /** Load, move and revert save through the plugin facade. */
  saveSettings: (options?: PersistSettingsOptions) => Promise<void>;
  migrateLegacySettings: () => boolean;
  repairMissingFolderPathsForFeeds: (
    isDeletedFolder: (path: string) => boolean,
  ) => Promise<void>;
  /** A reload rebinds the services only when they already exist. */
  hasFolderService: () => boolean;
  /** A first-load save builds the services first when they do not exist. */
  hasBackupService: () => boolean;
  bindSettingsBackedServices: () => void;
  initializeSettingsBackedServices: () => void;
  getAutoRefreshScheduler: () => FeedRefreshScheduler | null;
  refreshDashboardViews: () => Promise<void>;
  refreshSettingTab?: () => void;
  clearMissingSavedArticlePaths: () => SavedArticleAssociationUpdate[];
  notifySavedArticleAssociationUpdates: (
    updates: SavedArticleAssociationUpdate[],
  ) => Promise<void>;
}

/**
 * Reads and writes the plugin's settings object to disk: the startup and
 * reload load (bootstrap pointer, vault metadata location, null-load and
 * failed-load guards), every save through the metadata location with its content recorded for
 * the watcher, the watcher that reloads a synced data file, and moving the
 * metadata location.
 */
export class SettingsStore {
  /** Read by the plugin; only a load writes it. */
  wasNullSettingsLoad = false;
  /** Read and written by the plugin; a failed load blocks every save. */
  settingsLoadFailed = false;
  private stagedArrivalIssues: string[] = [];
  /** Latest watched v2 event, including one still being own-write filtered. */
  private v2WatchedEventGeneration = 0;
  /** Latest watched v2 event resolved by the debounced own-write filter. */
  private classifiedV2WatchedEventGeneration = 0;
  /** Latest confirmed external v2 event awaiting a complete validation. */
  private externalV2ValidationGeneration = 0;
  /** Latest external v2 event covered by a successful complete load. */
  private validatedExternalV2ValidationGeneration = 0;
  private hasDeferredStagedArrivalSave = false;
  /** Feeds the last load dropped because they were deleted (#2244, #2259). */
  private readonly droppedFeedIds = new Set<string>();
  /** Feeds dropped since startup, in case their shard was only late (#2244). */
  private readonly droppedFeeds = new Map<string, Feed>();
  private deferredStagedArrivalGroups: Record<string, unknown> | null = null;
  private hasNotifiedVaultMetadataFailure = false;
  private pluginFolderDataMissing = false;
  private settingsLoadIssueState: SettingsLoadIssue | null = null;
  private settingsLoadGeneration = 0;
  /**
   * Whether a load has started already. A later load keeps the settings
   * already in memory when it cannot read the folder a new pointer names;
   * the first one keeps the startup fallback.
   */
  private hasStartedSettingsLoad = false;
  /** True while the first load reads the articles behind Obsidian (#2093). */
  private isStartupLoadRunning = false;
  private isDisposed = false;
  /**
   * Comparable content of the plugin's own `data.json`, as last loaded or
   * written, so an external callback can tell a synced change from a write
   * this plugin made (#1400).
   */
  private pluginDataBaseline: string | null = null;
  /**
   * The same snapshot as `pluginDataBaseline`, kept as an object so a save can
   * tell which settings group each side changed (#1431).
   */
  private pluginDataBaselineData: Record<string, unknown> | null = null;
  /**
   * The metadata folder a reload could not read, while the settings still in
   * memory name the previous one. Watched alongside the current folder so
   * its `data.json` arriving later can recover the session without a restart.
   */
  private pendingMetadataFolder: string | null = null;
  private vaultMetadataReloadTimer: number | null = null;
  /**
   * The vault-location `data.json` as last written or loaded, as an object,
   * keyed like the Own write record (#1431).
   */
  private vaultDataBaselines = new Map<string, Record<string, unknown>>();
  /** Watched paths that fired an event since the last debounced check. */
  private touchedWatchedPaths = new Set<string>();
  /** Set when the external callback already judged the change a real one. */
  private externalChangeConfirmed = false;
  /**
   * Loads currently running. A save made while one runs is the load's own
   * follow-up write, so it does not re-enter the unseen-change guard (#1418).
   */
  private loadDepth = 0;
  /**
   * Settles when no load holds the write gate closed. A save that arrives
   * while a load has the gate closed would be dropped, so it waits here and
   * then writes on top of the loaded state (#1418).
   */
  private loadGate: Promise<void> | null = null;
  /** The article-state refresh a save started for an unseen synced change. */
  private unseenChangeRefresh: Promise<void> | null = null;
  private loadGateHolders = 0;
  /** A delivery's reload, until this device's own edits are merged back. */
  private deliveryReload: Promise<void> | null = null;
  private resolveLoadGate: (() => void) | null = null;

  /** What the last load read, before any edit, in the form a save writes. */
  private loadedSnapshot: Record<string, unknown> | null = null;
  /** The same without the deleted folders the load took out (#2290). */
  private loadedWithoutDeletedFolders: Record<string, unknown> | null = null;

  /** Pending while an import holds storage; other loads and saves wait. */
  private importRun: Promise<void> | null = null;

  /** Saves that have started and not settled, so an import can wait for them. */
  private readonly runningSaves = new Set<Promise<void>>();
  private articleStateFlushTimer: number | null = null;
  private queuedArticleStateChanges = 0;
  private articleStateFlush: Promise<void> | null = null;
  /**
   * Latest playback-progress change per article, journaled once per short
   * window instead of once per player event (#1380).
   */
  private pendingPlaybackChanges = new Map<string, UserStateJournalChange>();
  private playbackJournalTimer: number | null = null;
  /** One journal-failure notice per run of failures, not per append (#1380). */
  private warnedJournalAppendFailure = false;
  /**
   * Serialized journal appends from queued changes. A checkpoint, a settings
   * load, and an unload all wait for this before reading or rewriting the
   * snapshot, so a change is either folded in or replayed, never lost (#1387).
   */
  private journalAppendChain: Promise<void> = Promise.resolve();

  /** The `data.json` state this device last knew to be shared (ADR 0036). */
  private readonly ancestor: SettingsAncestorStore;
  /** The settings file the last load read, as an object, before it was changed. */
  private lastLoadedFile: Record<string, unknown> | null = null;

  constructor(
    private readonly app: App,
    private readonly options: SettingsStoreOptions,
  ) {
    this.ancestor = new SettingsAncestorStore(app);
    // The journal is device-local and obeys this store's one write gate, so
    // the store that owns the plugin folder and the gate configures it.
    this.options.feedStorageRepository.configureDeviceLocalJournal({
      pluginDir: this.resolvePluginDir(),
      pluginId: this.options.manifest.id,
      isPersistenceSuppressed: () => this.isPersistenceSuppressed(),
      getStorageMode: () => this.settings.storageMode,
    });
  }

  private resolvePluginDir(): string {
    return resolvePluginDir(this.options.manifest, this.app.vault.configDir);
  }

  /**
   * Whether the pointer names a plugin folder's `data/` folder and that
   * folder has no `data.json`. The pointer carries the config folder name of
   * the device that wrote it, so it matches by its `plugins/<id>/data` tail
   * as well as by this device's own plugin folder. A file that exists but
   * cannot be read is not absent.
   */
  private async isPluginDataFileAbsent(
    pointer: RssDashboardSettings,
  ): Promise<boolean> {
    const folder = getMetadataPath(pointer);
    if (folder === undefined) return false;
    const resolved = resolveDevicePluginPath(
      folder,
      this.resolvePluginDir(),
      this.options.manifest.id,
    );
    const own = normalizePath(`${this.resolvePluginDir()}/data`).toLowerCase();
    if (normalizePath(resolved).toLowerCase() !== own) return false;
    return this.isDataFileAbsent(resolved);
  }

  /**
   * Points the storage folder and the data.json location at this device's
   * plugin folder when they name another config folder's (a synced pointer or
   * a copied config folder). It changes the loaded copy only; the file keeps
   * its old text until the next normal save (#2028).
   */
  private resolveDeviceStoragePaths(settings: RssDashboardSettings | null) {
    if (!isRecord(settings)) return;
    const own = this.resolvePluginDir();
    for (const key of ["storageFolder", "metadataStorageFolder"] as const) {
      const value = settings[key];
      if (typeof value === "string") {
        settings[key] = resolveDevicePluginPath(
          value,
          own,
          this.options.manifest.id,
        );
      }
    }
  }

  /** Whether `folder` has no data.json. An existence check that fails is not absent. */
  private async isDataFileAbsent(folder: string): Promise<boolean> {
    try {
      return !(await this.app.vault.adapter.exists(`${folder}/data.json`));
    } catch {
      return false;
    }
  }

  private get settings(): RssDashboardSettings {
    return this.options.getSettings();
  }

  private get autoBackupCoordinator(): AutoBackupCoordinator {
    return this.options.autoBackupCoordinator;
  }

  private get feedStorageRepository(): FeedStorageRepository {
    return this.options.feedStorageRepository;
  }

  private get ownWrites(): OwnWriteRecord {
    return this.feedStorageRepository.ownWrites;
  }

  /**
   * Records what a load read from a watched file, so a later event for the
   * same content is recognized as this device's own (#1413).
   */
  recordMetadataFileRead(path: string, text: string): void {
    this.ownWrites.recordRead(path, text);
  }

  /**
   * Runs a plugin write to a watched metadata file and records its content,
   * so the watcher tells the plugin's own write from a synced change by
   * content, not timing (#1413).
   */
  writeMetadataFile<T>(
    path: string,
    content: string,
    writeFn: () => Promise<T>,
  ): Promise<T> {
    return this.ownWrites.write(path, content, writeFn);
  }

  private readWatchedFile(path: string): Promise<string> {
    return this.app.vault.adapter.read(path);
  }

  /** Clears the pending reload timer. */
  dispose(): void {
    this.isDisposed = true;
    // An unloaded plugin must not go on to save what its first load read.
    if (this.isStartupLoadRunning) this.settingsLoadGeneration += 1;
    if (this.vaultMetadataReloadTimer !== null) {
      window.clearTimeout(this.vaultMetadataReloadTimer);
      this.vaultMetadataReloadTimer = null;
    }
    this.clearArticleStateFlushTimer();
    this.clearPlaybackJournalTimer();
  }

  /**
   * Whether the vault's feed storage is on a deprecated mode (Legacy JSON or
   * Shard storage v1) and is therefore read-only at the 3.0 cutoff (ADR 0024).
   * This is the cutoff's own signal, distinct from `settingsLoadFailed`, which
   * means the load failed: a deprecated vault loads and displays normally, but
   * every generic write is suppressed.
   */
  public get isReadOnlyStorage(): boolean {
    return isDeprecatedStorageMode(this.settings.storageMode);
  }

  public get isStagedArrivalReadOnly(): boolean {
    return (
      this.stagedArrivalIssues.length > 0 ||
      this.externalV2ValidationGeneration >
        this.validatedExternalV2ValidationGeneration
    );
  }

  /**
   * True while the pointer names this device's own plugin-folder `data/`
   * folder and that folder holds no `data.json`. Obsidian Sync carries only the
   * plugin folder's top-level files, so a second device of a new install gets
   * the pointer and nothing else (#2034, ADR 0056). Writes stay suppressed by
   * `settingsLoadFailed` while this holds.
   */
  public get isPluginFolderDataMissing(): boolean {
    return this.pluginFolderDataMissing;
  }

  /**
   * Why the last finished load failed, or null when it succeeded. Unlike
   * `settingsLoadFailed` it is not true while a load is still running, so the
   * dashboard can show it without flashing on every reload (#2042).
   */
  public get settingsLoadIssue(): SettingsLoadIssue | null {
    return this.settingsLoadIssueState;
  }

  public get stagedArrivalRecoveryIssues(): string[] {
    const issues = [...this.stagedArrivalIssues];
    if (
      this.externalV2ValidationGeneration >
      this.validatedExternalV2ValidationGeneration
    ) {
      issues.push("External v2 files are being validated");
    }
    return issues;
  }

  /**
   * The one gate every write path checks. The 3.0 read-only cutoff joins
   * `settingsLoadFailed` here (ADR 0024), so every path that consults this
   * method inherits it. A v2 receiver also stays blocked until every
   * metadata-referenced shard and user-state.json validates after sync.
   */
  private isPersistenceSuppressed(): boolean {
    return (
      this.settingsLoadFailed ||
      this.isReadOnlyStorage ||
      this.isStagedArrivalReadOnly
    );
  }

  private clearArticleStateFlushTimer(): void {
    if (this.articleStateFlushTimer === null) return;
    window.clearTimeout(this.articleStateFlushTimer);
    this.articleStateFlushTimer = null;
  }

  private clearPlaybackJournalTimer(): void {
    if (this.playbackJournalTimer === null) return;
    window.clearTimeout(this.playbackJournalTimer);
    this.playbackJournalTimer = null;
  }

  /**
   * The persistence options that carry article state for the current storage
   * mode.
   *
   * Intentional exceptions (#1380):
   * - Shard storage v1 keeps state inside shard content, so an
   *   article-state-only pass cannot carry a change. That mode keeps the full
   *   save rather than dropping the read mark (deprecated by ADR 0006).
   * - Legacy JSON serializes the whole live settings object, so its state can
   *   only be written by the full `data.json` save.
   * - The device-local journal covers only the v2 shared `user-state.json`
   *   snapshot; the deprecated modes get no journal entry.
   */
  private queuedArticleStateScope(): PersistSettingsOptions {
    return this.settings.storageMode === "vault-shards"
      ? {}
      : { scope: "article-state" };
  }

  /** A value that compares two snapshots by content, for the plugin data. */
  private describePluginData(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (isRecord(value)) return comparableSnapshotJson(value);
    return JSON.stringify(value);
  }

  private async readBootstrapSettings(isInitialLoad: boolean): Promise<{
    data: RssDashboardSettings | null;
    vaultMetadataUnreadable: boolean;
    keepCurrentSettings: boolean;
  }> {
    // Step 1: load bootstrap pointer from plugin-default location
    let data = (await this.options.loadData()) as RssDashboardSettings | null;
    // Record what the file held so an external callback can compare against
    // it, whether this load read a pointer or the full settings (#1400).
    this.pluginDataBaseline = this.describePluginData(data);
    this.pluginDataBaselineData = isRecord(data) ? structuredClone(data) : null;
    this.lastLoadedFile = this.pluginDataBaselineData;
    let vaultMetadataUnreadable = false;
    let keepCurrentSettings = false;
    this.resolveDeviceStoragePaths(data);
    // Step 2: load full settings from the vault path named by the pointer
    if (data?.metadataStorageMode === "vault-location") {
      const vaultData = await loadMetadata(
        this.app,
        "vault-location",
        data.metadataStorageFolder,
      );
      if (vaultData) {
        const loadedPath = getMetadataPath(vaultData);
        if (loadedPath) {
          this.ownWrites.recordSnapshot(`${loadedPath}/data.json`, vaultData);
          const loadedFile = structuredClone(vaultData) as unknown as Record<
            string,
            unknown
          >;
          this.vaultDataBaselines.set(
            ownWriteKey(`${loadedPath}/data.json`),
            loadedFile,
          );
          this.lastLoadedFile = loadedFile;
        }
        this.resolveDeviceStoragePaths(vaultData);
        data = vaultData;
        storageLog("Metadata loaded from vault location", {
          folder: data.metadataStorageFolder,
        });
      } else {
        // Falling through would save defaults over the unreadable vault file,
        // so treat the pointer like a null load instead. A reload keeps the
        // settings already in memory rather than replacing them with
        // defaults that would then be saved over the synced copy.
        vaultMetadataUnreadable = true;
        keepCurrentSettings = !isInitialLoad;
        if (isInitialLoad) {
          this.pluginFolderDataMissing =
            await this.isPluginDataFileAbsent(data);
        }
        const unreadablePath = getMetadataPath(data);
        this.settingsLoadIssueState =
          unreadablePath === undefined
            ? { reason: "error" }
            : {
                reason: (await this.isDataFileAbsent(unreadablePath))
                  ? "absent"
                  : "unreadable",
                folder: unreadablePath,
              };
        // The file no longer holds what was recorded, so a later copy of that
        // old content must reload (#1413).
        if (unreadablePath) {
          this.ownWrites.forget(`${unreadablePath}/data.json`);
          this.vaultDataBaselines.delete(
            ownWriteKey(`${unreadablePath}/data.json`),
          );
        }
        if (keepCurrentSettings) {
          // Remember where the new pointer pointed. The settings still in
          // memory name the old folder, so the watcher has to know both
          // until a later load succeeds.
          this.pendingMetadataFolder = getMetadataPath(data) ?? null;
        }
        data = keepCurrentSettings
          ? null
          : structuredClone({ ...DEFAULT_SETTINGS, ...data });
        if (!this.hasNotifiedVaultMetadataFailure) {
          new Notice(
            "Could not read plugin metadata from the configured vault folder. Settings were not loaded and nothing has been overwritten.",
          );
          this.hasNotifiedVaultMetadataFailure = true;
        }
      }
    }
    return { data, vaultMetadataUnreadable, keepCurrentSettings };
  }

  /** Takes in what this device kept beside the settings file, for Sync. */
  private joinDeviceCopies(isNewInstall: boolean): boolean {
    const joined = [joinQueueCopy, joinDeletedArticlesCopy].map((join) =>
      join(this.app, this.settings, isNewInstall),
    );
    return joined.includes(true);
  }

  /**
   * A migration the load applied is written with a forced metadata save: the
   * baseline persist compares against is captured after the migration, so a
   * plain save writes nothing, the stored settings keep their old shape, and
   * every start would migrate and save again (#1524). A load that collapsed
   * feeds sharing a feedId is the same case (#1764).
   */
  private loadSaveOptions(
    didMigrate: boolean,
    didCollapseDuplicateFeeds: boolean,
    didKeepEdits: boolean,
    didJoinCopies: boolean,
  ): PersistSettingsOptions | undefined {
    return didMigrate ||
      didCollapseDuplicateFeeds ||
      didKeepEdits ||
      didJoinCopies
      ? { forceMetadata: true }
      : undefined;
  }

  private shouldSaveAfterLoad({
    wasNullLoad,
    hydrated,
    didMigrateKeywordRules,
    didCollapseDuplicateFeeds,
    didDropDeletedFeeds,
    didJoinCopies,
    didNormalizeAndDedupeItems,
    didClearMissingSavedArticlePaths,
    originalSettingsJson,
  }: {
    wasNullLoad: boolean;
    hydrated: Awaited<ReturnType<FeedStorageRepository["hydrateSettings"]>>;
    didMigrateKeywordRules: boolean;
    didCollapseDuplicateFeeds: boolean;
    didDropDeletedFeeds: boolean;
    didJoinCopies: boolean;
    didNormalizeAndDedupeItems: boolean;
    didClearMissingSavedArticlePaths: boolean;
    originalSettingsJson: string;
  }): boolean {
    // A load that normalized the stored settings differently from how they
    // were saved is not, in shard storage, a reason to save: the metadata
    // baseline persist compares against is captured after that normalization,
    // so persist would write nothing, and the save would only reopen every
    // unchanged shard. Fields the load derives on every start (such as a
    // feed's `lastRefreshAttemptCompletedAt`) made it true on every start
    // (#1519). Legacy JSON writes its whole snapshot unconditionally, so it
    // still saves a load that normalized something.
    const normalizedDifferently =
      !isShardBackedMode(this.settings.storageMode) &&
      serializeWithoutArticles(this.settings) !== originalSettingsJson;
    return (
      this.isTrustedLoad(wasNullLoad, hydrated) &&
      (didMigrateKeywordRules ||
        didCollapseDuplicateFeeds ||
        // The merge that follows a delivery saves this with this device's edits.
        ((didDropDeletedFeeds || didJoinCopies) &&
          this.deliveryReload === null) ||
        hydrated.didChange ||
        didNormalizeAndDedupeItems ||
        didClearMissingSavedArticlePaths ||
        normalizedDifferently)
    );
  }

  /**
   * Whether a load may be saved, and backed up. Skip a load from null
   * defaults: on a synced vault it likely means sync hasn't delivered
   * data.json yet, and writing empty defaults would clobber it. The vault
   * modify listener in onload() triggers loadSettings() again once sync
   * delivers the real data. A missing or corrupt user-state.json also makes
   * this load untrusted; the staged-arrival persistence gate separately blocks
   * writes while any referenced shard is missing or corrupt.
   */
  private isTrustedLoad(
    wasNullLoad: boolean,
    hydrated: Awaited<ReturnType<FeedStorageRepository["hydrateSettings"]>>,
  ): boolean {
    const isV2 = this.settings.storageMode === "vault-shards-v2";
    return !wasNullLoad && !(isV2 && hydrated.userStateLoaded === false);
  }

  /**
   * Drops the deleted feeds that a loaded file still lists. The record the
   * devices share decides, joined with this device's copy, since the file can
   * be older than the delete (#2259).
   *
   * A delete from before the record existed is only known here. Its shard went
   * with it, so storage would stay read-only waiting for it (#2244). Such a feed
   * stays when its shard is there, for the merge to settle: the other device
   * kept it, and its articles, over the delete.
   */
  private dropDeletedFeeds(): boolean {
    this.droppedFeedIds.clear();
    if (this.settings.storageMode !== "vault-shards-v2") return false;
    if (this.lastLoadedFile) this.ancestor.noteListedFeeds(this.lastLoadedFile);
    const ancestor = this.loadAncestor();
    const removals = this.joinFeedRemovals(ancestor);
    const removed = removedFeedIds(removals);
    const recorded = recordedFeedIds(removals);
    if (removed.size === 0 && !ancestor?.deletedFeeds?.length) return false;
    this.settings.feeds = this.settings.feeds.filter((feed) => {
      const { feedId } = feed;
      if (feedId === undefined) return true;
      const isDeletedHere =
        ancestor !== null &&
        !recorded.has(feedId) &&
        isFeedDeletedHere(ancestor, feedId) &&
        this.feedStorageRepository.getFeedShardHealth(feed) === "missing";
      if (!removed.has(feedId) && !isDeletedHere) return true;
      this.droppedFeedIds.add(feedId);
      if (isDeletedHere) this.droppedFeeds.set(feedId, feed);
      return false;
    });
    return this.droppedFeedIds.size > 0;
  }

  /** Drops deleted feeds, then folders, which read the record the first joins. */
  private dropDeletedEntries(): boolean {
    const didDropFeeds = this.dropDeletedFeeds();
    return this.dropDeletedFolders() || didDropFeeds;
  }

  /**
   * Drops the deleted folders that a loaded file still lists, and moves the
   * feeds another device put in one to the top level (#2290). Runs after the
   * record is joined.
   */
  private dropDeletedFolders(): boolean {
    this.loadedWithoutDeletedFolders = this.loadedSnapshot;
    if (this.settings.storageMode !== "vault-shards-v2") return false;
    const deleted = removalTimes(this.settings.feedRemovals);
    const changes = withoutDeletedFolders(this.settings, deleted);
    if (!changes.folders && !changes.feeds) return false;
    Object.assign(this.settings, changes);
    if (this.loadedSnapshot) {
      this.loadedWithoutDeletedFolders = {
        ...this.loadedSnapshot,
        ...withoutDeletedFolders(this.loadedSnapshot, deleted),
      };
    }
    // The services hold the lists this replaced.
    if (this.options.hasFolderService()) {
      this.options.bindSettingsBackedServices();
    }
    return true;
  }

  /**
   * Makes the folders that feeds name and the file lacks, except deleted ones.
   * The record is only read here: the load joins it after the shard reads.
   */
  private async repairMissingFolders(): Promise<void> {
    const deleted =
      this.settings.storageMode === "vault-shards-v2"
        ? removalTimes(
            mergeFeedRemovals(
              this.settings.feedRemovals,
              this.loadAncestor()?.feedRemovals,
            ),
          )
        : new Map<string, number>();
    await this.options.repairMissingFolderPathsForFeeds((path) =>
      isDeletedFolderPath(path, this.settings.folders, deleted),
    );
  }

  /**
   * Takes the loaded feed list, without what the load dropped, as the one the
   * next deletes are found against. From before the shard reads, so a feed
   * deleted during them still counts.
   */
  private noteLoadedFeeds(): void {
    if (this.settings.storageMode !== "vault-shards-v2") return;
    const snapshot = this.loadedWithoutDeletedFolders;
    const loaded = (snapshot?.feeds ?? []) as Feed[];
    this.feedStorageRepository.noteKnownFeeds(
      knownFeedsOf({
        feeds: loaded.filter(
          (feed) => !this.droppedFeedIds.has(feed.feedId ?? ""),
        ),
        folders: (snapshot?.folders ?? []) as Folder[],
        feedRemovals: this.settings.feedRemovals,
      }),
    );
  }

  /**
   * Notes the feeds and folders the user deleted around a load, before a merge
   * also takes some out for other reasons (#2259).
   */
  private recordUnsavedRemovals(replaced: SettingsBeforeReload | null): void {
    if (replaced) recordFeedRemovals(replaced.memory, replaced.knownFeeds);
    recordFeedRemovals(this.settings, this.feedStorageRepository.knownFeeds());
  }

  /**
   * Joins the loaded record of deletes with this device's copy. A file that
   * lists a feed or folder its own record calls deleted comes from a version
   * that does not read the record, so after a few rounds it is restored.
   */
  private joinFeedRemovals(
    ancestor: SettingsAncestor | null,
  ): RssDashboardSettings["feedRemovals"] {
    const file = this.lastLoadedFile;
    let removals = mergeFeedRemovals(
      this.settings.feedRemovals,
      ancestor?.feedRemovals,
    );
    if (file && ancestor) {
      const refused = removedFeedIds(file.feedRemovals);
      const listed = [
        ...this.settings.feeds.map((feed) => feed.feedId ?? ""),
        ...folderCreationTimes(this.settings.folders).keys(),
      ];
      const kept = listed
        .filter((key) => refused.has(key))
        .filter((key) => isDeleteSpent(ancestor, file, key));
      if (kept.length > 0) removals = restoreFeeds(removals, kept);
    }
    if (removals) this.settings.feedRemovals = removals;
    else delete this.settings.feedRemovals;
    return removals;
  }

  /**
   * Puts back a dropped feed whose shard has arrived since: another device
   * restored it after the delete, or still added articles to it (#2244).
   */
  private async restoreDroppedFeeds(): Promise<void> {
    for (const [feedId, feed] of [...this.droppedFeeds]) {
      const isListed = this.settings.feeds.some(
        (entry) => entry.feedId === feedId || entry.url === feed.url,
      );
      const path = getFeedShardPath(this.settings.storageFolder, feedId);
      if (!isListed && !(await this.app.vault.adapter.exists(path))) continue;
      this.droppedFeeds.delete(feedId);
      if (isListed) continue;
      this.settings.feeds.push({ ...feed, items: [] });
      this.hasDeferredStagedArrivalSave = true;
    }
  }

  /**
   * Forgets a dropped feed that a delivered file no longer lists: the other
   * device took the delete, so a shard that arrives later is an old one (#2244).
   */
  private forgetAgreedDeletes(file: Record<string, unknown>): void {
    if (!Array.isArray(file.feeds)) return;
    const listed = new Set(
      (file.feeds as Partial<Feed>[]).map((feed) => feed?.feedId),
    );
    for (const feedId of [...this.droppedFeeds.keys()]) {
      if (!listed.has(feedId)) this.droppedFeeds.delete(feedId);
    }
  }

  /**
   * The delivered file as its load left it: without the feeds and folders it
   * dropped, and with the joined record of deletes (#2244, #2259, #2290). A feed
   * keeps the folder the other device gave it, for the merge to compare.
   */
  private withoutDroppedFeeds(
    delivered: Record<string, unknown>,
  ): Record<string, unknown> {
    const { feedRemovals } = this.settings;
    const { folders } = withoutDeletedFolders(
      delivered,
      removalTimes(feedRemovals),
    );
    const file = { ...delivered, ...(folders && { folders }), feedRemovals };
    if (this.droppedFeedIds.size === 0 || !Array.isArray(delivered.feeds)) {
      return file;
    }
    const feeds = (delivered.feeds as Partial<Feed>[]).filter(
      (feed) => !this.droppedFeedIds.has(feed?.feedId ?? ""),
    );
    return { ...file, feeds };
  }

  private setStagedArrivalIssues(
    wasNullLoad: boolean,
    hydrated: Awaited<ReturnType<FeedStorageRepository["hydrateSettings"]>>,
  ): void {
    if (
      typeof this.feedStorageRepository.getStagedArrivalIssues !== "function"
    ) {
      // Some focused tests use a repository double that predates the staged
      // arrival seam; only the concrete repository can validate file health.
      this.stagedArrivalIssues = [];
      return;
    }
    this.stagedArrivalIssues = wasNullLoad
      ? []
      : this.feedStorageRepository.getStagedArrivalIssues(
          this.settings,
          hydrated,
        );
  }

  private markExternalV2ValidationComplete(
    generation: number,
    watchedEventGeneration: number,
  ): void {
    if (generation !== this.externalV2ValidationGeneration) return;
    if (watchedEventGeneration !== this.v2WatchedEventGeneration) return;
    if (
      this.classifiedV2WatchedEventGeneration !== this.v2WatchedEventGeneration
    ) {
      return;
    }
    if (this.settingsLoadFailed || this.stagedArrivalIssues.length > 0) return;
    this.validatedExternalV2ValidationGeneration = generation;
  }

  private clearSavedArticleAssociationsAfterLoad(
    vaultMetadataUnreadable: boolean,
    userStateLoaded: boolean | undefined,
  ): SavedArticleAssociationUpdate[] {
    if (
      vaultMetadataUnreadable ||
      userStateLoaded === false ||
      this.isStagedArrivalReadOnly
    ) {
      return [];
    }
    return this.options.clearMissingSavedArticlePaths();
  }

  private async notifyClearedAssociations(
    updates: SavedArticleAssociationUpdate[],
  ): Promise<void> {
    if (updates.length === 0) return;
    await this.options.notifySavedArticleAssociationUpdates(updates);
  }

  /**
   * Queues an article-state save when the load replayed changes of this device
   * that `user-state.json` does not hold, or kept state of a feed that another
   * device deleted (#2258). Sync keeps only one device's copy of
   * the file, so without this save the other devices would not see them until
   * the next change made here (#2229). The written file covers every replayed
   * change, so loading it again queues nothing.
   */
  private shareReplayedArticleState(
    wasNullLoad: boolean,
    hydrated: Awaited<ReturnType<FeedStorageRepository["hydrateSettings"]>>,
  ): void {
    if (!this.isTrustedLoad(wasNullLoad, hydrated)) return;
    if (!this.feedStorageRepository.userStateLacksChangesOfThisDevice()) return;
    void this.queueArticleStateSave();
  }

  /**
   * Takes the session's recovery baseline of the loaded state without
   * persisting anything. The baseline used to exist only because a load that
   * changed nothing still saved. A load that cannot be trusted takes none, as
   * it saves none. A failure is logged and retried by the next persisted
   * change.
   */
  private async recordRecoveryBaseline(
    wasNullLoad: boolean,
    hydrated: Awaited<ReturnType<FeedStorageRepository["hydrateSettings"]>>,
  ): Promise<void> {
    if (!this.isTrustedLoad(wasNullLoad, hydrated)) return;
    if (this.isPersistenceSuppressed()) return;
    // On the first load, onload() has not initialized the services yet, and
    // the snapshot needs the backup service.
    if (!this.options.hasBackupService()) {
      this.options.initializeSettingsBackedServices();
    }
    try {
      await this.autoBackupCoordinator.recordLoadedState();
    } catch (error) {
      console.error("[RSS Dashboard] Backup after load failed:", error);
    }
  }

  /** Drops all but one of the feeds that share a feedId; true if any went. */
  private collapseDuplicateFeeds(): boolean {
    const dropped = collapseDuplicateFeedIds(this.settings.feeds);
    if (dropped.length === 0) return false;
    storageLog("Dropped feeds that shared a feedId with another feed", {
      dropped,
    });
    return true;
  }

  /**
   * `onSettingsRead` runs once the settings and the feed list are in memory
   * and only the articles are missing. The write gate stays closed until those
   * are read too, so a caller that goes on then cannot save a partial list.
   */
  async loadSettings(onSettingsRead?: () => void): Promise<void> {
    while (this.importRun) await this.importRun;
    const loadGeneration = ++this.settingsLoadGeneration;
    const externalV2ValidationGeneration = this.externalV2ValidationGeneration;
    const watchedEventGeneration = this.v2WatchedEventGeneration;
    const isInitialLoad = !this.hasStartedSettingsLoad;
    this.hasStartedSettingsLoad = true;
    const replaced = this.captureReplacedSettings(isInitialLoad);
    this.wasNullSettingsLoad = false;
    this.loadDepth += 1;
    const releaseLoadGate = this.closeLoadGate(isInitialLoad);
    try {
      // A synced reload replaces the in-memory snapshot. Pending local changes
      // must already be in the journal before it is read, or this load would
      // drop them; replay then applies them over the reloaded snapshot
      // (#1387). Close the failed-load write gate before waiting, so a save
      // requested while an append settles cannot write over the load. An
      // append accepted by the previous state still lands: its gate check ran
      // when it was queued (#1380).
      this.settingsLoadFailed = true;
      await this.settleJournalAppends();
      storageLog("Loading plugin settings");
      const { data, vaultMetadataUnreadable, keepCurrentSettings } =
        await this.readBootstrapSettings(isInitialLoad);
      if (loadGeneration !== this.settingsLoadGeneration) return;
      if (keepCurrentSettings) {
        // A reload could not read the folder its new pointer names. Keep the
        // live settings and close the write gate so nothing overwrites them
        // with a fallback; a later successful load opens the gate again.
        this.settingsLoadFailed = true;
        return;
      }
      // Track whether we bootstrapped from null (possible pending sync)
      const wasNullLoad = data === null || vaultMetadataUnreadable;
      this.wasNullSettingsLoad = wasNullLoad;
      const mergedSettings = Object.assign({}, DEFAULT_SETTINGS, data ?? {});
      const originalSettingsJson = serializeWithoutArticles(mergedSettings);
      const loadedItemsByFeedId = this.collectLoadedItems();
      const lastSaved = this.feedStorageRepository.lastSavedSettings();
      this.options.setSettings(loadAndNormalizeSettings(data));
      // A fresh install has no data.json yet. Record the installed release
      // in memory so the first real save stores it, and What's New does not
      // treat a brand-new user as upgrading on their next launch. A synced
      // data.json that arrives later replaces these settings entirely.
      if (data === null) {
        this.settings.lastShownVersion = this.options.manifest.version;
      }
      const didJoinCopies = this.joinDeviceCopies(data === null);
      // A reload after startup (e.g. a synced data.json) replaces the settings
      // object, so services built from the previous one must follow it.
      if (this.options.hasFolderService()) {
        this.options.bindSettingsBackedServices();
      }
      if (data === null) this.useFreshInstallStorage();
      // Two feeds sharing a feedId cannot both be refreshed or opened, since
      // lookups take the first match. Heal it before anything reads the list
      // (#1764).
      const didCollapseDuplicateFeeds = this.collapseDuplicateFeeds();
      const didMigrateKeywordRules = this.options.migrateLegacySettings();
      await this.repairMissingFolders();
      // Taken before the slow shard reads, so an edit made meanwhile shows.
      this.loadedSnapshot = this.feedStorageRepository.snapshotSettings(
        this.settings,
      );
      await this.restoreDroppedFeeds();
      const hydrated = await this.loadArticles(
        loadedItemsByFeedId,
        onSettingsRead,
      );
      const didDropDeletedFeeds = this.dropDeletedEntries();
      // The next save writes the feed files without them.
      dropDeletedArticles(this.settings);
      this.noteLoadedFeeds();
      this.setStagedArrivalIssues(wasNullLoad, hydrated);
      // The replaced settings hold these edits and any later ones, so they are
      // put back from there; this is for a load that has none to read.
      if (replaced === null) {
        this.reapplyDeferredStagedArrivalGroups(loadedItemsByFeedId);
      }
      storageLog("Settings hydrated", {
        mode: this.settings.storageMode,
        folder: this.settings.storageFolder,
        feedCount: this.settings.feeds.length,
        hydratedShardCount: hydrated.shardCount,
      });
      const didNormalizeAndDedupeItems = dedupeAndNormalizeFeedItems(
        this.settings.feeds,
        { useFirstSeenDateFallback: this.settings.useFirstSeenDateFallback },
      );
      if (loadGeneration !== this.settingsLoadGeneration) return;
      const savedArticleAssociationUpdates =
        this.clearSavedArticleAssociationsAfterLoad(
          vaultMetadataUnreadable,
          hydrated.userStateLoaded,
        );
      if (!vaultMetadataUnreadable) {
        this.hasNotifiedVaultMetadataFailure = false;
        this.pluginFolderDataMissing = false;
        this.settingsLoadIssueState = null;
      }
      this.settingsLoadFailed = vaultMetadataUnreadable;
      // The gate is open again, so the load can drop the journal records the
      // snapshot it read at the start already covers. Hydration could not do it
      // itself: it runs while the write gate is still closed (#1520).
      await this.feedStorageRepository.completeUserStateLoad();
      this.markExternalV2ValidationComplete(
        externalV2ValidationGeneration,
        watchedEventGeneration,
      );
      this.seedAncestor(wasNullLoad, isInitialLoad);
      const didKeepEdits = this.keepEditsMadeDuringLoad(
        replaced,
        lastSaved,
        wasNullLoad,
      );
      releaseLoadGate();
      const shouldSave = this.shouldSaveAfterLoad({
        wasNullLoad,
        hydrated,
        didMigrateKeywordRules,
        didCollapseDuplicateFeeds,
        didDropDeletedFeeds,
        didJoinCopies,
        didNormalizeAndDedupeItems,
        didClearMissingSavedArticlePaths:
          savedArticleAssociationUpdates.length > 0,
        originalSettingsJson,
      });
      if (shouldSave || didKeepEdits) {
        await this.saveAfterLoad(
          this.loadSaveOptions(
            didMigrateKeywordRules,
            didCollapseDuplicateFeeds,
            didKeepEdits,
            didJoinCopies,
          ),
          didKeepEdits,
        );
      }
      this.shareReplayedArticleState(wasNullLoad, hydrated);
      // A load that saved has already taken the baseline; this is a no-op then.
      await this.recordRecoveryBaseline(wasNullLoad, hydrated);
      // A delivery's reload still has to merge this device's edits; it flushes
      // after that.
      if (this.deliveryReload === null) {
        await this.flushDeferredStagedArrivalSave();
      }
      await this.notifyClearedAssociations(savedArticleAssociationUpdates);
      this.options.getAutoRefreshScheduler()?.reschedule();
      // A successful load ends any recovery from an unreadable pointer.
      this.pendingMetadataFolder = null;
    } catch (error) {
      if (loadGeneration !== this.settingsLoadGeneration) return;
      storageError("Error loading plugin settings", error);
      new Notice(
        `Error loading settings: ${
          error instanceof Error ? error.message : "Unknown error"
        }`,
      );
      this.options.setSettings(structuredClone(DEFAULT_SETTINGS));
      if (this.options.hasFolderService()) {
        this.options.bindSettingsBackedServices();
      }
      this.settingsLoadFailed = true;
      this.settingsLoadIssueState = { reason: "error" };
      // Drop the checkpoints the failed load may have remembered without
      // truncating anything: its gate is closed (#1520).
      await this.feedStorageRepository.completeUserStateLoad();
    } finally {
      this.loadDepth -= 1;
      releaseLoadGate();
    }
  }

  private loadArticles(
    loadedItemsByFeedId: Map<string, FeedItem[]>,
    onSettingsRead?: () => void,
  ): ReturnType<FeedStorageRepository["hydrateSettings"]> {
    onSettingsRead?.();
    return this.feedStorageRepository.hydrateSettings(
      this.settings,
      loadedItemsByFeedId,
    );
  }

  /**
   * A fresh install keeps its feed shards and article state inside the plugin
   * folder, so uninstalling the plugin removes them too. Only a null load is
   * changed: existing installs keep the vault folder they already use, and a
   * synced data.json that arrives later replaces this.
   */
  private useFreshInstallStorage(): void {
    const pluginDir = normalizePath(this.resolvePluginDir());
    this.settings.metadataStorageMode = "vault-location";
    this.settings.metadataStorageFolder = `${pluginDir}/data`;
    this.settings.metadataStorageSchemaVersion = 2;
    this.settings.storageFolder = `${pluginDir}/data/feeds`;
  }

  /**
   * Saves what a load changed. When that includes an edit made meanwhile, a
   * failure must not read as a failed load, which would replace the settings
   * with defaults and lose the edit (#2227); the next save writes it.
   */
  private async saveAfterLoad(
    options: PersistSettingsOptions | undefined,
    didKeepEdits: boolean,
  ): Promise<void> {
    // On the first load, onload() has not initialized the services yet, and
    // this save's backup snapshot needs the backup service.
    if (!this.options.hasBackupService()) {
      this.options.initializeSettingsBackedServices();
    }
    try {
      await this.options.saveSettings(options);
    } catch (error) {
      if (!didKeepEdits) throw error;
      storageError("Could not save edits made during a load", error);
      if (this.loadedSnapshot) {
        this.feedStorageRepository.resetLastSavedSettings(this.loadedSnapshot);
      }
    }
  }

  /**
   * A device with no ancestor yet starts from the settings it loaded at
   * startup, in the form a save writes, so a file that predates a default does
   * not read as changed (ADR 0036). A later reload never seeds: a delivery's
   * own load would make the ancestor the delivered file, and the merge would
   * then read every edit of this device as unshared. Never moves an ancestor
   * that exists, and a null load holds defaults, not a shared state.
   */
  private seedAncestor(wasNullLoad: boolean, isInitialLoad: boolean): void {
    if (wasNullLoad || !isInitialLoad) return;
    if (this.settings.storageMode !== "vault-shards-v2") return;
    this.ancestor.seedIfMissing(
      this.settings as unknown as Record<string, unknown>,
    );
  }

  /**
   * The settings a reload is about to replace, with the file they came from, so
   * edits still made to them while it runs can be kept (#2227). Null when they
   * are not this device's own loaded settings, such as the defaults a failed or
   * empty load left. Called before the load closes the write gate.
   */
  private captureReplacedSettings(
    isInitialLoad: boolean,
  ): SettingsBeforeReload | null {
    if (isInitialLoad || this.settingsLoadFailed) return null;
    if (this.wasNullSettingsLoad) return null;
    if (this.settings.storageMode !== "vault-shards-v2") return null;
    return this.describeSettingsBeforeReload();
  }

  /**
   * Puts edits made while the load ran into the loaded settings, and returns
   * whether there were any to save (#2227). Saves are suppressed during a load,
   * so without this an edit to the replaced settings was gone, and one to the
   * loaded settings was never written. When another device's `data.json` was
   * loaded, `keepEditsAfterDelivery` merges the replaced settings instead.
   * A load without a usable `user-state.json` keeps them too: storage is
   * read-only then, so they wait for a later save.
   * Runs without an await, so no edit can land in between.
   */
  private keepEditsMadeDuringLoad(
    replaced: SettingsBeforeReload | null,
    lastSaved: Record<string, unknown> | null,
    wasNullLoad: boolean,
  ): boolean {
    if (wasNullLoad) return false;
    if (this.settings.storageMode !== "vault-shards-v2") return false;
    if (this.settingsLoadFailed || this.loadedSnapshot === null) return false;
    this.recordUnsavedRemovals(replaced);
    const live = this.feedStorageRepository.snapshotSettings(this.settings);
    // With edits still waiting for a save, all that differs from the same file
    // is an edit; what was last saved may already hold some of them.
    const loaded = this.loadedWithoutDeletedFolders ?? this.loadedSnapshot;
    const saved = this.hasDeferredStagedArrivalSave ? loaded : lastSaved;
    const canCarry =
      replaced !== null && saved !== null && this.isSameFile(replaced);
    const { merged, groups } = findEditsDuringLoad(
      loaded,
      live,
      canCarry
        ? {
            saved,
            memory: this.feedStorageRepository.snapshotSettings(
              replaced.memory,
            ),
          }
        : null,
    );
    if (groups.length === 0) return false;
    storageLog("Kept edits made while settings were loading", { groups });
    this.adoptOverLoadedFeeds(merged, live, replaced?.memory.feeds ?? []);
    if (!this.isStagedArrivalReadOnly) return true;
    this.hasDeferredStagedArrivalSave = true;
    this.deferredStagedArrivalGroups = {
      ...this.deferredStagedArrivalGroups,
      ...Object.fromEntries(
        groups.map((group) => [group, structuredClone(merged[group])]),
      ),
    };
    return false;
  }

  /** Whether the load read the `data.json` this device already had. */
  private isSameFile(before: SettingsBeforeReload): boolean {
    const metadataPath = getMetadataPath(this.settings);
    return (
      this.lastLoadedFile !== null &&
      (metadataPath ? `${metadataPath}/data.json` : null) === before.filePath &&
      comparableSnapshotJson(this.lastLoadedFile) === before.fileComparable
    );
  }

  /**
   * Adopts merged settings, taking the articles of a feed the load did not know
   * from the replaced settings, and a kept rename into the loaded articles.
   */
  private adoptOverLoadedFeeds(
    merged: Record<string, unknown>,
    live: Record<string, unknown>,
    replacedFeeds: readonly Feed[],
  ): void {
    const known = new Set(this.settings.feeds.map((feed) => feed.feedId));
    const loadedTitles = new Map(
      ((this.loadedSnapshot?.feeds ?? []) as Feed[]).map((feed) => [
        feed.feedId,
        feed.title,
      ]),
    );
    const adopted = this.adoptMergedSettings(merged, live);
    for (const feed of this.settings.feeds) {
      if (!known.has(feed.feedId)) {
        const replaced = replacedFeeds.find((f) => f.feedId === feed.feedId);
        if (replaced) feed.items = replaced.items;
      } else if ((loadedTitles.get(feed.feedId) ?? feed.title) !== feed.title) {
        for (const item of feed.items) item.feedTitle = feed.title;
      }
    }
    if (adopted.length === 0) return;
    // The services hold the lists the adoption replaced.
    if (this.options.hasFolderService()) {
      this.options.bindSettingsBackedServices();
    }
  }

  /** The articles each feed holds now, so a reload can keep them (#1441). */
  private collectLoadedItems(): Map<string, FeedItem[]> {
    const loaded = new Map<string, FeedItem[]>();
    for (const feed of this.settings?.feeds ?? []) {
      if (feed.feedId && feed.items.length > 0) {
        loaded.set(feed.feedId, feed.items);
      }
    }
    return loaded;
  }

  private getVaultFilePath(fileOrPath?: unknown): string {
    if (typeof fileOrPath === "string") return fileOrPath;
    if (isRecord(fileOrPath) && typeof fileOrPath.path === "string") {
      return fileOrPath.path;
    }
    return "";
  }

  private isWatchedMetadataPath(filePath: string): boolean {
    // When running in tests the settings.metadataStorageMode may be
    // "plugin-default" but tests expect the watcher to consider the
    // default vault folder (.rss-dashboard-data). Use the resolved
    // metadataFolder when available, otherwise fall back to the
    // conventional default folder name so tests behave deterministically.
    const metadataFolder = getMetadataPath(this.settings ?? DEFAULT_SETTINGS);
    const folders = new Set([metadataFolder ?? DEFAULT_METADATA_FOLDER]);
    if (this.pendingMetadataFolder) {
      // The new pointer's folder is still watched while the old settings
      // are in memory, so its files arriving later end the recovery.
      folders.add(this.pendingMetadataFolder);
    }

    const normalizedBase = filePath.replace(/^\/+|\/+$/g, "");

    return [...folders].some((folder) => {
      const normalizedFolder = folder.replace(/^\/+|\/+$/g, "");
      return (
        normalizedBase === `${normalizedFolder}/data.json` ||
        normalizedBase === `${normalizedFolder}/user-state.json`
      );
    });
  }

  /**
   * Queues one debounced reload shared by the watcher and the callback. The
   * watcher passes the path that fired; at the end of the wait every touched
   * file is read, and the reload is skipped only when each still holds what
   * this device last wrote or loaded there (#1413).
   */
  private scheduleMetadataReload(touchedPath?: string): void {
    if (touchedPath === undefined) this.externalChangeConfirmed = true;
    else this.touchedWatchedPaths.add(touchedPath);
    if (this.settings.storageMode === "vault-shards-v2") {
      this.v2WatchedEventGeneration += 1;
    }
    if (this.vaultMetadataReloadTimer !== null) {
      window.clearTimeout(this.vaultMetadataReloadTimer);
    }

    this.vaultMetadataReloadTimer = window.setTimeout(() => {
      this.vaultMetadataReloadTimer = null;
      void (async () => {
        const touched = [...this.touchedWatchedPaths];
        const confirmed = this.externalChangeConfirmed;
        const watchedEventGeneration = this.v2WatchedEventGeneration;
        this.touchedWatchedPaths.clear();
        this.externalChangeConfirmed = false;
        let hasExternalChange = confirmed;
        if (!confirmed) {
          // A save still landing has already moved the own-write record, so
          // comparing now would report this device's own write as a synced
          // change (#2091).
          await this.feedStorageRepository.settleUserStateSaves();
          const matches = await Promise.all(
            touched.map((path) =>
              this.ownWrites.matchesDisk(path, (file) =>
                this.readWatchedFile(file),
              ),
            ),
          );
          if (this.settings.storageMode === "vault-shards-v2") {
            this.classifiedV2WatchedEventGeneration = Math.max(
              this.classifiedV2WatchedEventGeneration,
              watchedEventGeneration,
            );
          }
          hasExternalChange = matches.some((match) => !match);
          if (
            matches.every(Boolean) &&
            this.externalV2ValidationGeneration ===
              this.validatedExternalV2ValidationGeneration
          ) {
            return;
          }
        } else if (this.settings.storageMode === "vault-shards-v2") {
          this.classifiedV2WatchedEventGeneration = Math.max(
            this.classifiedV2WatchedEventGeneration,
            watchedEventGeneration,
          );
        }
        // Marking the change blocks writes, which would cut off a save that is
        // still writing and leave its edit out of `data.json` (#2227).
        await this.settleStorageWork();
        if (this.settings.storageMode === "vault-shards-v2") {
          if (hasExternalChange) {
            const wasReadOnly = this.isStagedArrivalReadOnly;
            this.externalV2ValidationGeneration = Math.max(
              this.externalV2ValidationGeneration,
              watchedEventGeneration,
            );
            if (!wasReadOnly) {
              void this.options.refreshDashboardViews();
              this.options.refreshSettingTab?.();
            }
          }
        }
        await this.reloadAfterDelivery();
        await this.options.refreshDashboardViews();
        this.options.refreshSettingTab?.();
      })();
    }, 1500);
  }

  /** True while the settings in memory are whole: loaded, and not changing. */
  public get isDataSettled(): boolean {
    return !this.settingsLoadFailed && !this.isStorageBusy();
  }

  private isStorageBusy(): boolean {
    return (
      this.importRun !== null ||
      this.loadGate !== null ||
      this.deliveryReload !== null ||
      this.runningSaves.size > 0
    );
  }

  /** Resolves once no import, load, delivery merge or save is running. */
  private async settleStorageWork(): Promise<void> {
    while (this.isStorageBusy()) {
      if (this.importRun) await this.importRun;
      if (this.deliveryReload) await this.deliveryReload;
      await this.settleLoadGate();
      await Promise.allSettled([...this.runningSaves]);
    }
  }

  /**
   * Loads what another device delivered, keeping this device's own edits. One
   * at a time: a reload that started between another's load and its merge closed
   * the write gate, so the merge was skipped and the edits were lost (#2227).
   */
  async reloadAfterDelivery(): Promise<void> {
    // Several reloads can wait for the same work and wake together, so the one
    // that comes second has to see the first; no await may follow this check.
    while (this.isStorageBusy()) await this.settleStorageWork();
    let finish: () => void = () => {};
    this.deliveryReload = new Promise<void>((resolve) => {
      finish = resolve;
    });
    try {
      const before = this.captureBeforeReload();
      await this.options.loadSettings();
      if (before !== null) await this.keepEditsAfterDelivery(before);
      this.forgetRemovedArticleState();
      await this.flushDeferredStagedArrivalSave();
    } finally {
      this.deliveryReload = null;
      finish();
    }
  }

  /**
   * Puts a usable `user-state.json` in place, as the user chose, and loads it.
   * The recovery hold blocks saves, and this write is what ends it (#2268).
   * It waits for a running load, which also holds the write gate closed. False
   * means that nothing was restored.
   */
  async restoreUserState(source: UserStateRestoreSource): Promise<boolean> {
    while (this.isStorageBusy()) await this.settleStorageWork();
    if (this.settingsLoadFailed || this.isReadOnlyStorage) return false;
    const didRestore = await this.feedStorageRepository.restoreUserState(
      this.settings,
      source,
    );
    await this.reloadAfterDelivery();
    return didRestore;
  }

  /**
   * Once a delivery is merged, a feed that is gone was deleted on both devices.
   * Its article state must not return if the feed is added again (#2258).
   */
  private forgetRemovedArticleState(): void {
    if (this.settingsLoadFailed || this.wasNullSettingsLoad) return;
    if (this.isStagedArrivalReadOnly) return;
    this.feedStorageRepository.forgetUnlistedArticleState(this.settings);
  }

  /**
   * Marks a load as holding the write gate closed. The returned function
   * releases it and is safe to call more than once; the gate opens for
   * waiting saves when every holder has released (#1418).
   */
  private closeLoadGate(isInitialLoad: boolean): () => void {
    if (isInitialLoad) this.isStartupLoadRunning = true;
    if (this.loadGateHolders === 0) {
      this.loadGate = new Promise<void>((resolve) => {
        this.resolveLoadGate = resolve;
      });
    }
    this.loadGateHolders += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (isInitialLoad) this.isStartupLoadRunning = false;
      this.loadGateHolders -= 1;
      if (this.loadGateHolders > 0) return;
      this.resolveLoadGate?.();
      this.loadGate = null;
      this.resolveLoadGate = null;
    };
  }

  /** Resolves once no load has the write gate closed. */
  async settleLoadGate(): Promise<void> {
    if (this.loadGate) await this.loadGate;
  }

  /** Read through a method so a check made across an await is not narrowed. */
  private runningUnseenChangeRefresh(): Promise<void> | null {
    return this.unseenChangeRefresh;
  }

  private userStatePath(): string {
    const folder = resolveMetadataFolder(this.settings.metadataStorageFolder);
    return normalizePath(`${folder}/user-state.json`);
  }

  /** Whether `user-state.json` holds a change this device has not loaded. */
  private async hasUnseenUserStateChange(): Promise<boolean> {
    const path = this.userStatePath();
    // A damaged file leaves no record to compare the next one with (#2268).
    return (
      (await this.ownWrites.hasUnseenChange(path, (file) =>
        this.readWatchedFile(file),
      )) ||
      (await this.feedStorageRepository.hasUserStateArrivedAfterRestore(
        this.settings,
      ))
    );
  }

  /**
   * Keeps a save from writing over a synced change it has not loaded (#1418).
   * `user-state.json` is compared with what this device last wrote or loaded;
   * a difference is an unseen change, so the article state is refreshed from
   * it first and the save then writes on top. Journal replay carries this
   * device's pending toggles across the refresh, and the settings object is
   * kept, so a settings edit awaiting this save survives. The comparison is
   * the only cost when nothing changed. The refresh loads only that file, so
   * it forgets only that file's pending reload; a shard or settings change
   * queued in the same window keeps its reload (#1509). A save that finds a
   * refresh already running waits for it. The queued flush waits for a reload already running
   * (see `flushPendingWrites`); a direct save during one stays suppressed.
   */
  private async loadUnseenChangesBeforeSave(): Promise<void> {
    if (this.settingsLoadFailed || this.isStagedArrivalReadOnly) return;
    if (this.unseenChangeRefresh) {
      await this.unseenChangeRefresh;
      return;
    }
    // A save during a load stays suppressed by the closed write gate, as
    // before; the load's own follow-up save must not re-enter this guard.
    if (this.loadDepth > 0 || this.loadGate) return;
    // The own-write record moves before a write lands, so comparing during
    // this device's own save would mistake the old snapshot for a synced
    // change and load it over newer state (#2091).
    await this.feedStorageRepository.settleUserStateSaves();
    if (!(await this.hasUnseenUserStateChange())) return;
    // A save that ran the same check meanwhile already began the refresh.
    const running = this.runningUnseenChangeRefresh();
    if (running) {
      await running;
      return;
    }
    if (this.loadDepth > 0 || this.loadGate) return;
    storageLog("Refreshing article state from a synced change before saving");
    this.touchedWatchedPaths.delete(this.userStatePath());
    if (
      this.touchedWatchedPaths.size === 0 &&
      !this.externalChangeConfirmed &&
      this.vaultMetadataReloadTimer !== null
    ) {
      window.clearTimeout(this.vaultMetadataReloadTimer);
      this.vaultMetadataReloadTimer = null;
    }
    const refresh = this.feedStorageRepository.refreshArticleState(
      this.settings,
    );
    this.unseenChangeRefresh = refresh;
    try {
      await refresh;
    } finally {
      this.unseenChangeRefresh = null;
    }
    void this.options.refreshDashboardViews();
  }

  /** Whether `data.json` holds a change this device has not loaded. */
  private async hasUnseenSettingsChange(): Promise<boolean> {
    const metadataPath = getMetadataPath(this.settings);
    if (metadataPath) {
      return this.ownWrites.hasUnseenChange(
        `${metadataPath}/data.json`,
        (file) => this.readWatchedFile(file),
      );
    }
    const current = await this.options.loadData();
    return this.describePluginData(current) !== this.pluginDataBaseline;
  }

  /** Whether a feed's shard holds a change this device has not loaded. */
  private async hasUnseenShardChange(): Promise<boolean> {
    if (this.settings.storageMode !== "vault-shards-v2") return false;
    const folder = this.settings.storageFolder;
    const changes = await Promise.all(
      this.settings.feeds
        .flatMap((feed) => feed.feedId ?? [])
        .map((feedId) =>
          this.ownWrites.hasUnseenChange(
            getFeedShardPath(folder, feedId),
            (file) => this.readWatchedFile(file),
          ),
        ),
    );
    return changes.some(Boolean);
  }

  /**
   * Gives `run`, an import, sole use of the settings and storage (#2127). It
   * starts with running loads and saves finished and synced changes in memory,
   * so it can copy the current data and put it back. Loads and saves requested
   * meanwhile wait, except the import's own, which pass `withinImport`.
   */
  async holdStorageForImport<T>(run: () => Promise<T>): Promise<T> {
    do {
      await this.settleStorageWork();
      await this.loadUnseenChangesBeforeImport();
    } while (
      // Work that started during the last step; no await may follow this check.
      this.isStorageBusy()
    );
    let finish: () => void = () => {};
    this.importRun = new Promise<void>((resolve) => {
      finish = resolve;
    });
    try {
      return await run();
    } finally {
      this.importRun = null;
      finish();
    }
  }

  /**
   * Loads synced changes still waiting for their reload, so that an import
   * replaces them, and a failed import restores them, as part of the current
   * data (#2127). A save alone would merge a synced `data.json` into the
   * imported one. A changed `data.json` or shard gets the full reload its
   * arrival would have run, which also reads `user-state.json`.
   */
  private async loadUnseenChangesBeforeImport(): Promise<void> {
    if (this.isPersistenceSuppressed()) return;
    if (
      (await this.hasUnseenSettingsChange()) ||
      (await this.hasUnseenShardChange())
    ) {
      await this.reloadAfterDelivery();
      return;
    }
    await this.loadUnseenChangesBeforeSave();
  }

  /**
   * Reacts to Obsidian's callback for the plugin's own `data.json` changing
   * outside the plugin, for example when Obsidian Sync delivers another
   * device's copy. Obsidian doesn't index the config folder, so no vault
   * event fires for it (probe #1403, row c1).
   *
   * The content comparison already filters out the plugin's own writes
   * (#1400).
   */
  async handleExternalSettingsChange(): Promise<void> {
    let current: unknown;
    try {
      current = await this.options.loadData();
    } catch (error) {
      storageError(
        "Could not read plugin settings after an external change",
        error,
      );
      return;
    }
    if (this.describePluginData(current) === this.pluginDataBaseline) return;
    this.scheduleMetadataReload();
  }

  /**
   * Takes what a reload replaces, before it runs: the settings object, and the
   * comparable content of the file this device last wrote or loaded. Null
   * outside Shard v2 and during a load. Also null when a failed or empty load
   * left the defaults in memory: merged as this device's settings, their empty
   * feed list would delete every feed (#2227).
   */
  private captureBeforeReload(): SettingsBeforeReload | null {
    if (this.settings.storageMode !== "vault-shards-v2") return null;
    if (this.loadDepth > 0 || this.loadGate) return null;
    if (
      this.wasNullSettingsLoad ||
      this.settingsLoadIssueState?.reason === "error"
    ) {
      return null;
    }
    return this.describeSettingsBeforeReload();
  }

  private describeSettingsBeforeReload(): SettingsBeforeReload {
    const metadataPath = getMetadataPath(this.settings);
    const filePath = metadataPath ? `${metadataPath}/data.json` : null;
    return {
      memory: this.settings,
      fileComparable: filePath
        ? (this.ownWrites.comparableOf(filePath) ?? null)
        : this.pluginDataBaseline,
      filePath,
      itemsBefore: this.collectLoadedItems(),
      ancestor: this.loadAncestor(),
      knownFeeds: this.feedStorageRepository.knownFeeds(),
    };
  }

  /** Without a readable one, the delivered file stands. */
  private loadAncestor(): SettingsAncestor | null {
    try {
      return this.ancestor.load();
    } catch (error) {
      storageLog("Could not read the settings ancestor", { error });
      return null;
    }
  }

  /**
   * Merges a delivered `data.json` with this device's own edits after the
   * reload has loaded it (#1452, ADR 0036). Sync replaces the file whole, so an
   * edit this device already saved is gone from disk when the other device's
   * file arrives; the ancestor tells which side changed what. An entry changed
   * on one side only takes that side, and one both sides changed takes the
   * delivered value, which both devices then settle on. The edits of this
   * device that survive are put back into memory and saved, so the file Sync
   * carries next holds both devices' edits. The delivered file then becomes
   * the ancestor. A reload that found only this device's own `data.json`, for
   * a shard or `user-state.json`, leaves the ancestor where it is. Fails open:
   * on an error the delivered file stands, as before.
   */
  private async keepEditsAfterDelivery(
    before: SettingsBeforeReload,
  ): Promise<void> {
    if (this.settingsLoadFailed || this.isReadOnlyStorage) return;
    const file = this.lastLoadedFile;
    if (file === null || Object.keys(file).length === 0) return;
    if (before.fileComparable === null) return;
    if (comparableSnapshotJson(file) === before.fileComparable) return;
    const metadataPath = getMetadataPath(this.settings);
    if ((metadataPath ? `${metadataPath}/data.json` : null) !== before.filePath)
      return;
    try {
      await this.mergeDeliveredFile(before, file);
    } catch (error) {
      storageLog("Settings merge failed; the delivered file stands", { error });
      this.ancestor.record(file);
    }
  }

  /**
   * Runs the load's normalization over the kept groups, so an entry taken from
   * a delivered file that predates a default gets it as a loaded one would.
   * Works on a copy, so memory's own objects are not changed.
   */
  private normalizeKeptGroups(
    file: Record<string, unknown>,
    keptGroups: Record<string, unknown>,
  ): Record<string, unknown> {
    const normalized = loadAndNormalizeSettings(
      structuredClone({ ...file, ...keptGroups }),
    ) as unknown as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(keptGroups).map((group) => [group, normalized[group]]),
    );
  }

  private async mergeDeliveredFile(
    before: SettingsBeforeReload,
    file: Record<string, unknown>,
  ): Promise<void> {
    this.recordUnsavedRemovals(before);
    const ancestor = before.ancestor;
    // Unrecorded, a dropped feed reads as added if the other device keeps it.
    const merging = this.withoutDroppedFeeds(file);
    this.forgetAgreedDeletes(file);
    this.ancestor.record(merging);
    if (ancestor === null) return;
    const result = mergeSettingsAgainstAncestor(
      ancestor,
      merging,
      before.memory as unknown as Record<string, unknown>,
      { diskWinsConflicts: true, deliveredRemovals: file.feedRemovals },
    );
    this.ancestor.settle(file, result.merged, !this.isStagedArrivalReadOnly);
    if (this.isStagedArrivalReadOnly && Array.isArray(merging.feeds)) {
      const asFeedEntries = (value: unknown): Record<string, unknown>[] =>
        Array.isArray(value)
          ? value.filter(
              (entry): entry is Record<string, unknown> =>
                typeof entry === "object" &&
                entry !== null &&
                !Array.isArray(entry),
            )
          : [];
      const priorFeedIds = new Set(
        asFeedEntries(before.memory.feeds)
          .map((feed) => feed.feedId)
          .filter((feedId): feedId is string => typeof feedId === "string"),
      );
      const mergedFeeds = asFeedEntries(result.merged.feeds);
      const mergedFeedIds = new Set(
        mergedFeeds
          .map((feed) => feed.feedId)
          .filter((feedId): feedId is string => typeof feedId === "string"),
      );
      const newlyDeliveredFeeds = asFeedEntries(merging.feeds).filter(
        (feed) =>
          typeof feed.feedId === "string" &&
          !priorFeedIds.has(feed.feedId) &&
          !mergedFeedIds.has(feed.feedId) &&
          !isFeedDeletedHere(ancestor, feed.feedId),
      );
      if (newlyDeliveredFeeds.length > 0) {
        result.merged.feeds = [...mergedFeeds, ...newlyDeliveredFeeds];
      }
    }
    if (result.conflicts.length > 0 || result.conflictEntries.length > 0) {
      storageLog("Settings changed on both sides; keeping the delivered", {
        groups: result.conflicts,
        entries: result.conflictEntries,
      });
      new Notice(
        "A change synced from another device replaced an edit made on this device.",
      );
    }
    const kept = groupsKeptFromMemory(ancestor, file, result.merged);
    if (kept.length === 0) {
      this.deferredStagedArrivalGroups = null;
      return;
    }
    const keptGroups = Object.fromEntries(
      kept
        .filter((group) => group in result.merged)
        .map((group) => [group, result.merged[group]]),
    );
    // An edit made to the loaded settings since the load is newer (#2227).
    const live = this.feedStorageRepository.snapshotSettings(this.settings);
    const applied = this.adoptMergedSettings(
      mergeOverLiveSettings(
        this.loadedWithoutDeletedFolders ?? live,
        live,
        this.normalizeKeptGroups(file, keptGroups),
      ),
      live,
    );
    for (const feed of this.settings.feeds) {
      if (feed.items.length > 0) continue;
      // A feed added after the reload started is not in `itemsBefore` (#2227).
      const items =
        before.itemsBefore.get(feed.feedId ?? "") ??
        before.memory.feeds.find((entry) => entry.feedId === feed.feedId)
          ?.items;
      if (items) feed.items = items;
    }
    this.feedStorageRepository.noteKnownFeeds(knownFeedsOf(this.settings));
    storageLog("Kept edits made here over a delivered settings file", {
      groups: applied,
    });
    if (this.isStagedArrivalReadOnly) {
      this.hasDeferredStagedArrivalSave = true;
      this.deferredStagedArrivalGroups = structuredClone(keptGroups);
      return;
    }
    // The load already put the queue of this device in memory, so a plain save
    // would find nothing to write.
    await this.options.saveSettings({ forceMetadata: true });
  }

  /** `itemsBefore` has the articles of a deferred feed that is not saved yet. */
  private reapplyDeferredStagedArrivalGroups(
    itemsBefore: ReadonlyMap<string, FeedItem[]>,
  ): void {
    const groups = this.deferredStagedArrivalGroups;
    if (groups === null || !this.lastLoadedFile) return;
    const loadedItems = new Map(
      this.settings.feeds.map((feed) => [feed.feedId ?? "", feed.items]),
    );
    const loadedRemovals = this.settings.feedRemovals;
    this.adoptMergedSettings(
      this.normalizeKeptGroups(this.lastLoadedFile, groups),
      {},
    );
    // These groups are older than the loaded file. A feed that only one of them
    // lists was not deleted or put back by the user (#2259).
    const removals = mergeFeedRemovals(
      loadedRemovals,
      this.settings.feedRemovals,
    );
    if (removals) this.settings.feedRemovals = removals;
    const removed = removedFeedIds(removals);
    this.settings.feeds = this.settings.feeds.filter(
      (feed) => !removed.has(feed.feedId ?? ""),
    );
    Object.assign(
      this.settings,
      withoutDeletedFolders(this.settings, removalTimes(removals)),
    );
    this.feedStorageRepository.noteKnownFeeds(knownFeedsOf(this.settings));
    for (const feed of this.settings.feeds) {
      if (feed.items.length === 0) {
        const feedId = feed.feedId ?? "";
        const items = loadedItems.get(feedId) ?? itemsBefore.get(feedId);
        if (items) feed.items = items;
      }
    }
  }

  private async flushDeferredStagedArrivalSave(): Promise<void> {
    if (!this.hasDeferredStagedArrivalSave || this.isPersistenceSuppressed()) {
      return;
    }
    this.hasDeferredStagedArrivalSave = false;
    try {
      await this.options.saveSettings({ forceMetadata: true });
      this.deferredStagedArrivalGroups = null;
    } catch (error) {
      this.hasDeferredStagedArrivalSave = true;
      throw error;
    }
  }

  private isWatchedShardPath(filePath: string): boolean {
    const currentSettings = this.settings ?? DEFAULT_SETTINGS;
    if (currentSettings.storageMode !== "vault-shards-v2") {
      return false;
    }

    const storageFolder =
      currentSettings.storageFolder || DEFAULT_SETTINGS.storageFolder;
    const normalizedFolder = normalizeFolderPath(storageFolder);
    if (!normalizedFolder) return false;

    const normalizedFile = normalizePath(
      filePath.trim().replace(/\\/g, "/"),
    ).replace(/^\/+|\/+$/g, "");

    const folderPrefix = `${normalizedFolder.replace(/^\/+|\/+$/g, "")}/`;
    if (!normalizedFile.startsWith(folderPrefix)) {
      return false;
    }

    const remainder = normalizedFile.slice(folderPrefix.length);
    if (remainder.includes("/") || !remainder.endsWith(".json")) {
      return false;
    }

    return remainder.length > 5;
  }

  /**
   * Obsidian fires `create` for every file that already exists while it
   * indexes the vault, which on a cold launch follows `onload`. Comparing each
   * shard's content there would read them all a second time (#2076), so a
   * shard the load just read is recognized by its modified time and size.
   */
  private isShardUnchangedSinceLoad(file: unknown): boolean {
    const path = this.getVaultFilePath(file);
    if (!path || !this.isWatchedShardPath(path)) return false;
    const { stat } = file as { stat?: FileStamp };
    return this.ownWrites.isUnchangedSinceRead(path, stat);
  }

  /**
   * Watches the vault for a change to the metadata folder's data files and
   * reloads the settings after a debounce. Only the plugin may register
   * events, so each `vault.on` reference goes straight to `registerEvent`.
   */
  registerVaultMetadataChangeListeners(
    registerEvent: (ref: EventRef) => void,
    onRename?: (
      file: { path: string },
      oldPath: string,
      isFolder: boolean,
    ) => void,
  ): void {
    const vault = this.app.vault as unknown as {
      on?: (event: string, callback: (...args: unknown[]) => void) => EventRef;
    };
    if (typeof vault.on !== "function") return;

    const scheduleReload = async (
      file?: unknown,
      oldPath?: unknown,
    ): Promise<void> => {
      const filePath = this.getVaultFilePath(file);

      // A shard is judged like the other watched files: by its comparable
      // content, after the debounce (#1422). The plugin's own write returns
      // here, as before, so its echo never restarts a pending reload.
      if (filePath && this.isWatchedShardPath(filePath)) {
        // The startup load records what each file held as it goes, so an event
        // that comes meanwhile can only be judged once it is over (#2093).
        if (this.isStartupLoadRunning) {
          await this.settleLoadGate();
          if (this.isDisposed || this.isShardUnchangedSinceLoad(file)) return;
        }
        if (
          await this.ownWrites.matchesDisk(filePath, (file) =>
            this.readWatchedFile(file),
          )
        ) {
          return;
        }
        this.scheduleMetadataReload(filePath);
        return;
      }

      const candidatePaths: string[] = [];
      if (filePath) {
        candidatePaths.push(filePath);
      }
      if (typeof oldPath === "string") {
        candidatePaths.push(oldPath);
      }

      const watchedPaths = candidatePaths.filter((candidatePath) =>
        this.isWatchedMetadataPath(candidatePath),
      );

      if (watchedPaths.length === 0) return;

      if (this.isStartupLoadRunning) {
        await this.settleLoadGate();
        if (this.isDisposed) return;
      }
      for (const watchedPath of watchedPaths) {
        this.scheduleMetadataReload(watchedPath);
      }
    };

    registerEvent(vault.on("modify", (file) => void scheduleReload(file)));
    registerEvent(
      vault.on("create", (file) => {
        if (this.isShardUnchangedSinceLoad(file)) return;
        void scheduleReload(file);
      }),
    );
    registerEvent(
      vault.on("rename", (file, oldPath) => {
        void scheduleReload(file, oldPath);
        const path = this.getVaultFilePath(file);
        if (!path || typeof oldPath !== "string") return;
        onRename?.({ path }, oldPath, file instanceof TFolder);
      }),
    );
  }

  /**
   * Creates a save callback that persists metadata to the appropriate location
   * based on the current metadataStorageMode.
   */
  private async savePluginData(
    data: unknown,
    guardUnseenChanges = true,
    requireWrite = false,
  ): Promise<void> {
    if (this.isMetadataWriteBlocked(requireWrite)) return;
    let toWrite = data;
    if (guardUnseenChanges && isRecord(data)) {
      toWrite = await this.mergeUnseenSettingsChanges(
        data,
        {
          comparable: this.pluginDataBaseline,
          data: this.pluginDataBaselineData,
        },
        async () => await this.options.loadData(),
        "data.json",
        null,
      );
    }
    // Record what this save writes before it lands, so the external callback
    // treats the file it produces as our own write, not a synced change.
    const previousBaseline = this.pluginDataBaseline;
    const previousBaselineData = this.pluginDataBaselineData;
    const writtenBaseline = this.describePluginData(toWrite);
    this.pluginDataBaseline = writtenBaseline;
    // A copy, so later in-place edits to the live settings cannot move it.
    this.pluginDataBaselineData = isRecord(toWrite)
      ? structuredClone(toWrite)
      : null;
    try {
      await this.options.saveData(toWrite);
    } catch (error) {
      // Only restore if no later save replaced the baseline meanwhile.
      if (this.pluginDataBaseline === writtenBaseline) {
        this.pluginDataBaseline = previousBaseline;
        this.pluginDataBaselineData = previousBaselineData;
      }
      throw error;
    }
  }

  /**
   * Keeps a settings save from writing over a synced group it has not loaded
   * (#1431). The file is compared with what this device last wrote or loaded;
   * a difference is an unseen change, merged per top-level group: disk's value
   * where this device left the group alone, memory's where both changed (the
   * conflict is logged by group name). The groups taken from disk are copied
   * into the live settings so memory and disk agree, and that file's pending
   * reload is dropped, since this save has now loaded what it announced. A
   * pending reload for a synced shard stays, so the adopted feed still reads
   * its articles from it (#1501). A full load would replace unsaved settings,
   * so none runs. Fails open: a missing or unreadable file writes memory as
   * before. Shard v2 only, and never during a load.
   *
   * `loadedSettingsPath` names the file this save read, when it is a vault
   * path. Plugin-default metadata mode saves through `saveData()`, which has
   * no vault path of its own, and passes null.
   */
  private async mergeUnseenSettingsChanges(
    data: Record<string, unknown>,
    baseline: {
      comparable: string | null;
      data: Record<string, unknown> | null;
    },
    readDisk: () => Promise<unknown>,
    where: string,
    loadedSettingsPath: string | null,
  ): Promise<Record<string, unknown>> {
    if (this.settings.storageMode !== "vault-shards-v2") return data;
    if (this.loadDepth > 0 || this.loadGate) return data;
    if (baseline.comparable === null || baseline.data === null) return data;
    let disk: unknown;
    try {
      disk = await readDisk();
    } catch (error) {
      storageLog("Settings file unreadable before save", { where, error });
      return data;
    }
    // An empty record is not a settings file; trusting it would read every
    // group as deleted.
    if (!isRecord(disk) || Object.keys(disk).length === 0) {
      storageLog("Settings file missing or invalid before save", { where });
      return data;
    }
    // A load that began during the read owns the settings now.
    if (this.loadDepth > 0 || this.loadGate) return data;
    if (comparableSnapshotJson(disk) === baseline.comparable) return data;

    try {
      const {
        merged,
        conflicts,
        adoptedEntries,
        conflictEntries,
        droppedEntries,
        danglingEntries,
        duplicateEntries,
      } = mergeSettingsGroups(baseline.data, disk, data);
      if (conflicts.length > 0 || conflictEntries.length > 0) {
        storageLog("Settings changed on both sides; keeping this device's", {
          where,
          groups: conflicts,
          entries: conflictEntries,
        });
      }
      if (adoptedEntries.length > 0) {
        storageLog("Adopting synced settings entries before saving", {
          where,
          entries: adoptedEntries,
        });
      }
      if (droppedEntries.length > 0) {
        storageLog("Dropping synced folders whose parent is gone", {
          where,
          entries: droppedEntries,
        });
      }
      if (danglingEntries.length > 0) {
        storageLog("Synced feeds name a folder that is not here", {
          where,
          entries: danglingEntries,
        });
      }
      if (duplicateEntries.length > 0) {
        storageLog("Duplicate synced settings entries; keeping the first", {
          where,
          entries: duplicateEntries,
        });
      }
      const applied = this.adoptMergedSettings(merged, data);
      this.feedStorageRepository.noteKnownFeeds(
        knownFeedsOf(merged as unknown as RssDashboardSettings),
      );
      if (applied.length === 0) return merged;
      storageLog("Adopting synced settings groups before saving", {
        where,
        groups: applied,
      });
      this.dropPendingSettingsReload(loadedSettingsPath);
      void this.options.refreshDashboardViews();
      return merged;
    } catch (error) {
      storageLog("Settings merge failed; saving this device's", {
        where,
        error,
      });
      return data;
    }
  }

  /**
   * Forgets the reload the settings file this save loaded announced, now that
   * the save has that content in memory. Pending shard paths keep their reload
   * (#1501), because the save adopted their feed entries without their
   * articles, and a pending `user-state.json` change keeps its reload too. The
   * timer stops only when nothing is left to read.
   */
  private dropPendingSettingsReload(loadedSettingsPath: string | null): void {
    if (loadedSettingsPath !== null) {
      const loaded = normalizePath(loadedSettingsPath);
      for (const path of this.touchedWatchedPaths) {
        if (normalizePath(path) === loaded) {
          this.touchedWatchedPaths.delete(path);
        }
      }
    }
    this.externalChangeConfirmed = false;
    if (
      this.touchedWatchedPaths.size === 0 &&
      this.vaultMetadataReloadTimer !== null
    ) {
      window.clearTimeout(this.vaultMetadataReloadTimer);
      this.vaultMetadataReloadTimer = null;
    }
  }

  /**
   * Copies every merged group that differs from this device's snapshot into the
   * live settings, and returns their names. Entries adopted per feed or folder
   * arrive here too, because the merge already folded them into the group.
   * The file's `feeds` carry no items, so each feed keeps the items already in
   * memory.
   */
  private adoptMergedSettings(
    merged: Record<string, unknown>,
    memory: Record<string, unknown>,
  ): string[] {
    const live = this.settings as unknown as Record<string, unknown>;
    const adopted: string[] = [];
    const sameGroup = (left: unknown, right: unknown): boolean =>
      comparableSnapshotJson({ group: left }) ===
      comparableSnapshotJson({ group: right });
    for (const group of Object.keys(merged)) {
      if (sameGroup(merged[group], memory[group])) continue;
      const value = merged[group];
      if (value === undefined) {
        delete live[group];
        adopted.push(group);
        continue;
      }
      const copy = structuredClone(value);
      if (group === "feeds" && Array.isArray(copy)) {
        const items = new Map(
          this.settings.feeds.map((feed) => [feed.feedId, feed.items]),
        );
        live[group] = copy.map((feed: Record<string, unknown>) => ({
          ...feed,
          items: items.get(feed.feedId as string | undefined) ?? [],
        }));
      } else {
        live[group] = copy;
      }
      adopted.push(group);
    }
    return adopted;
  }

  /**
   * Whether a metadata write must be skipped. With `requireWrite` it throws
   * instead: feed shards may already be written, so the save is incomplete.
   */
  private isMetadataWriteBlocked(requireWrite: boolean): boolean {
    if (!this.isPersistenceSuppressed()) return false;
    if (requireWrite) throw new Error("Storage became read-only while saving.");
    return true;
  }

  getMetadataSaveCallback(
    requireWrite = false,
  ): (data: unknown) => Promise<void> {
    return async (data: unknown): Promise<void> => {
      if (this.isMetadataWriteBlocked(requireWrite)) return;
      let settingsData = data as RssDashboardSettings;
      const metadataPath = getMetadataPath(this.settings);
      if (metadataPath) {
        try {
          await ensureMetadataFolderExists(this.app, this.settings);
          const dataFilePath = `${metadataPath}/data.json`;
          const dataKey = ownWriteKey(dataFilePath);
          if (isRecord(data)) {
            settingsData = (await this.mergeUnseenSettingsChanges(
              data,
              {
                comparable: this.ownWrites.comparableOf(dataFilePath) ?? null,
                data: this.vaultDataBaselines.get(dataKey) ?? null,
              },
              async () =>
                JSON.parse(
                  await this.app.vault.adapter.read(dataFilePath),
                ) as unknown,
              dataFilePath,
              dataFilePath,
            )) as unknown as RssDashboardSettings;
          }
          const jsonContent = JSON.stringify(settingsData, null, 2);
          await this.writeMetadataFile(
            dataFilePath,
            jsonContent,
            async () =>
              await this.app.vault.adapter.write(dataFilePath, jsonContent),
          );
          if (isRecord(settingsData)) {
            this.vaultDataBaselines.set(dataKey, structuredClone(settingsData));
          }
          storageLog("Metadata saved to vault location", {
            path: dataFilePath,
          });
          // Bootstrap pointer only — just enough for loadSettings to
          // find the vault data.json on restart. Does NOT write full
          // settings to .obsidian, preventing the stale-read bug on mobile.
          await this.savePluginData(
            {
              metadataStorageMode: this.settings.metadataStorageMode,
              metadataStorageFolder: this.settings.metadataStorageFolder,
              metadataStorageSchemaVersion:
                this.settings.metadataStorageSchemaVersion,
            },
            false,
            requireWrite,
          );
        } catch (error) {
          storageError("Failed to save metadata to vault location", error);
          throw error;
        }
      } else {
        await this.savePluginData(settingsData, true, requireWrite);
        storageLog("Metadata saved to plugin default location");
      }
      this.noteOwnSettingsWrite(settingsData);
    };
  }

  /** A failure only costs a later merge its hint, so it never fails the save. */
  private noteOwnSettingsWrite(written: RssDashboardSettings): void {
    if (this.settings.storageMode !== "vault-shards-v2") return;
    try {
      saveQueueCopy(this.app, written);
      saveDeletedArticlesCopy(this.app, written);
      this.ancestor.noteOwnWrite(written as unknown as Record<string, unknown>);
    } catch (error) {
      storageLog("Could not record this device's settings write", { error });
    }
  }

  async saveSettings(options: PersistSettingsOptions = {}): Promise<void> {
    if (!options.withinImport) {
      while (this.importRun) await this.importRun;
    }
    const save = this.runSave(options);
    this.runningSaves.add(save);
    try {
      await save;
    } finally {
      this.runningSaves.delete(save);
    }
  }

  /**
   * Whether this save must also create `user-state.json`: without it the next
   * start takes the vault for one whose files are still arriving, and locks it
   * (#2301). Before the first feed that holds only in the plugin folder, which
   * never syncs. In a vault folder the real file may still be on its way.
   */
  private isFirstSaveOfNewInstall(): boolean {
    if (!this.wasNullSettingsLoad) return false;
    if (this.settings.storageMode !== "vault-shards-v2") return false;
    if (this.settings.feeds.length > 0) return true;
    const folder = getMetadataPath(this.settings);
    return (
      folder !== undefined &&
      isInsidePluginFolder(
        folder,
        this.options.manifest,
        this.app.vault.configDir,
      )
    );
  }

  private async runSave(options: PersistSettingsOptions): Promise<void> {
    if (!options.withinImport) await this.loadUnseenChangesBeforeSave();
    if (this.isPersistenceSuppressed()) {
      if (options.requireWrite) throw new StorageWriteBlockedError();
      return;
    }
    // Any queued change must be on disk before this write folds the journal
    // into the snapshot and advances its checkpoint (#1387).
    await this.settleJournalAppends();
    storageLog("saveSettings invoked", {
      mode: this.settings.storageMode,
      folder: this.settings.storageFolder,
      metadataMode: this.settings.metadataStorageMode,
      feedCount: this.settings.feeds.length,
    });

    try {
      const persistOptions = this.isFirstSaveOfNewInstall()
        ? { ...options, initializeEmptyUserState: true }
        : options;
      const result = await this.feedStorageRepository.persistSettings(
        this.settings,
        this.getMetadataSaveCallback(options.requireWrite),
        persistOptions,
      );
      storageLog("saveSettings completed", result);
      // The save loaded synced articles, so their pending reload finds nothing
      // new and would not show them (#2228).
      if (result.mergedShardCount) void this.options.refreshDashboardViews();
      try {
        await this.autoBackupCoordinator.recordPersistedChange();
      } catch (error) {
        console.error("[RSS Dashboard] Backup after save failed:", error);
      }
      this.options.getAutoRefreshScheduler()?.reschedule();
    } catch (error) {
      storageError("saveSettings failed", error, {
        mode: this.settings.storageMode,
        folder: this.settings.storageFolder,
        metadataMode: this.settings.metadataStorageMode,
      });
      throw error;
    }
  }

  /**
   * Appends the change to the device-local journal, serially and behind the
   * same gate as every other write. The gate is read synchronously here, when
   * the change is queued, so a load that closes it while an earlier append is
   * still settling does not discard the change that was already accepted
   * (#1380). Errors are logged rather than rejecting: the coalesced snapshot
   * write that follows still carries the change while this session lasts, and
   * callers ignore this promise.
   */
  private appendJournalChanges(
    changes: readonly UserStateJournalChange[],
  ): Promise<void> {
    if (changes.length === 0) return this.journalAppendChain;
    if (this.isPersistenceSuppressed()) return this.journalAppendChain;
    return this.appendAcceptedJournalChanges(changes);
  }

  /**
   * Queues a change that was accepted while the write gate was open. Callers
   * have already checked the gate; the append must still land if the gate
   * closes before it runs (#1380).
   */
  private appendAcceptedJournalChanges(
    changes: readonly UserStateJournalChange[],
  ): Promise<void> {
    if (changes.length === 0) return this.journalAppendChain;
    const run = this.journalAppendChain.then(async () => {
      try {
        await this.feedStorageRepository.recordArticleStateChanges(changes);
        this.warnedJournalAppendFailure = false;
      } catch (error) {
        storageError("Failed to append to the user-state journal", error);
        // A silent failure would leave the user believing a change is durable.
        // Notify once per run of failures rather than on every event (#1380).
        if (!this.warnedJournalAppendFailure) {
          this.warnedJournalAppendFailure = true;
          new Notice(
            `RSS Dashboard: Failed to record an article state change: ${
              error instanceof Error ? error.message : "Unknown error"
            }`,
          );
        }
      }
    });
    this.journalAppendChain = run;
    return run;
  }

  /**
   * Remembers the latest playback position for one article. Player events
   * arrive far too often to journal each one, so articles are coalesced and
   * appended after a short window; a flush, a load, or a save settles them
   * immediately (#1380).
   */
  public recordPlaybackProgressChange(change: UserStateJournalChange): void {
    if (this.isPersistenceSuppressed()) return;
    this.pendingPlaybackChanges.set(`${change.feedId}:${change.guid}`, change);
    if (this.playbackJournalTimer !== null) return;
    this.playbackJournalTimer = window.setTimeout(() => {
      this.playbackJournalTimer = null;
      void this.flushPlaybackChanges();
    }, PLAYBACK_JOURNAL_WINDOW_MS);
  }

  private flushPlaybackChanges(): Promise<void> {
    this.clearPlaybackJournalTimer();
    if (this.pendingPlaybackChanges.size === 0) return this.journalAppendChain;
    const changes = [...this.pendingPlaybackChanges.values()];
    this.pendingPlaybackChanges.clear();
    return this.appendAcceptedJournalChanges(changes);
  }

  /** Resolves once every journal append requested so far has finished. */
  private async settleJournalAppends(): Promise<void> {
    await this.flushPlaybackChanges();
    await this.journalAppendChain;
  }

  /**
   * Records that article state changed (read, starred, tags, saved, or
   * playback progress). The changed identity and fields are appended to the
   * device-local journal immediately so they survive an abrupt close, then the
   * snapshot write runs after the interaction: changes inside one window share
   * one checkpoint, and passing the size threshold flushes without waiting for
   * the window (#1387). Callers never await this.
   *
   * @returns the journal append, which resolves even on failure; production
   * callers ignore it, tests may await it to observe durability.
   */
  queueArticleStateSave(
    changes: readonly UserStateJournalChange[] = [],
  ): Promise<void> {
    if (this.isPersistenceSuppressed()) return Promise.resolve();
    const appended = this.appendJournalChanges(changes);
    this.queuedArticleStateChanges += 1;
    if (this.queuedArticleStateChanges >= ARTICLE_STATE_FLUSH_THRESHOLD) {
      void this.flushPendingWrites();
      return appended;
    }
    if (this.articleStateFlushTimer !== null) return appended;
    this.articleStateFlushTimer = window.setTimeout(() => {
      this.articleStateFlushTimer = null;
      void this.flushPendingWrites();
    }, ARTICLE_STATE_FLUSH_WINDOW_MS);
    return appended;
  }

  /**
   * Writes every queued article-state change now and resolves only once the
   * write has landed. Unload, export, migration, and repair use it for a
   * consistent snapshot. A failed write shows one Notice and never rejects:
   * the next load reconciles from the last persisted snapshot.
   */
  async flushPendingWrites(): Promise<void> {
    this.clearArticleStateFlushTimer();
    await this.settleJournalAppends();
    if (this.articleStateFlush) await this.articleStateFlush;
    if (this.queuedArticleStateChanges === 0) return;
    this.queuedArticleStateChanges = 0;
    // A reload in flight has closed the write gate; wait for it so the queued
    // change is written on top of the reloaded state, not dropped (#1418).
    await this.settleLoadGate();
    if (this.isPersistenceSuppressed()) return;
    const flush = this.persistQueuedArticleState();
    this.articleStateFlush = flush;
    try {
      await flush;
    } finally {
      if (this.articleStateFlush === flush) this.articleStateFlush = null;
    }
  }

  /**
   * Appends article-state changes to the device-local journal and resolves when
   * they are durable. Callers that are followed by a full save use this so the
   * save can fold the records it just queued (#1387).
   */
  recordArticleStateChanges(
    changes: readonly UserStateJournalChange[],
  ): Promise<void> {
    return this.appendJournalChanges(changes);
  }

  /**
   * The persistence options that carry article state for the current storage
   * mode. The coalesced queue uses them; a caller that must observe failure
   * (the Reader's rollback) passes them to `saveSettings` directly.
   */
  articleStatePersistOptions(): PersistSettingsOptions {
    return this.queuedArticleStateScope();
  }

  private async persistQueuedArticleState(): Promise<void> {
    try {
      await this.saveSettings(this.articleStatePersistOptions());
    } catch (error) {
      storageError("Queued article-state save failed", error, {
        mode: this.settings.storageMode,
      });
      new Notice(
        `RSS Dashboard: Failed to save article state changes: ${
          error instanceof Error ? error.message : "Unknown error"
        }`,
      );
    }
  }

  /**
   * Migrate metadata from plugin-default location to user-configured vault folder.
   * Steps:
   * 1. Ensure metadata folder exists (idempotent)
   * 2. Write settings to new vault location
   * 3. Update metadataStorageMode to "vault-location"
   * 4. Persist updated settings
   */
  async migrateMetadataToVaultLocation(): Promise<void> {
    if (this.isPersistenceSuppressed()) return;
    if (this.settings.metadataStorageMode === "vault-location") {
      new Notice("Already using vault location for metadata storage");
      return;
    }

    try {
      // Resolve the target path using vault-location mode (before updating mode in settings)
      const targetSettingsForPath: RssDashboardSettings = {
        ...this.settings,
        metadataStorageMode: "vault-location",
      };
      const metadataPath = getMetadataPath(targetSettingsForPath);
      if (!metadataPath) {
        throw new Error("Failed to resolve metadata storage path");
      }

      // Ensure the target folder exists
      await ensureMetadataFolderExists(this.app, targetSettingsForPath);

      // Write current settings to vault location as JSON
      const settingsJson = JSON.stringify(this.settings, null, 2);
      const dataFilePath = `${metadataPath}/data.json`;
      await this.writeMetadataFile(
        dataFilePath,
        settingsJson,
        async () =>
          await this.app.vault.adapter.write(dataFilePath, settingsJson),
      );

      // Update mode and persist using the dual-mode save callback
      this.settings.metadataStorageMode = "vault-location";
      await this.options.saveSettings();

      new Notice(`Metadata migrated to vault location: ${metadataPath}`);
    } catch (error) {
      storageError("Metadata migration failed", error);
      // Revert mode on error (no partial state)
      this.settings.metadataStorageMode = "plugin-default";
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      new Notice(`Vault migration failed: ${errorMessage}`);
      throw error;
    }
  }

  /**
   * Revert metadata from vault-location back to plugin-default location.
   * Steps:
   * 1. Read settings from current vault location (already in memory)
   * 2. Write back to plugin-default location via Plugin.saveData()
   * 3. Update metadataStorageMode to "plugin-default"
   * 4. Optionally clean up vault-location data.json
   */
  async revertMetadataToPluginDefault(): Promise<void> {
    if (this.isPersistenceSuppressed()) return;
    if (this.settings.metadataStorageMode === "plugin-default") {
      new Notice("Already using plugin default for metadata storage");
      return;
    }
    try {
      // Current settings are already in memory, just switch the mode
      this.settings.metadataStorageMode = "plugin-default";
      // Save using Plugin.saveData() (plugin-default location)
      await this.savePluginData(this.settings, false);
      // Optionally clean up the vault-location file
      const oldMetadataPath = this.settings.metadataStorageFolder;
      if (oldMetadataPath) {
        try {
          const dataFilePath = `${oldMetadataPath}/data.json`;
          const file = this.app.vault.getAbstractFileByPath(dataFilePath);
          if (file && !(file instanceof TFolder)) {
            await this.app.fileManager.trashFile(file);
            storageLog("Deleted old vault metadata file", {
              path: dataFilePath,
            });
          }
        } catch (cleanupError) {
          storageLog(
            "Cleanup of vault metadata file failed (non-fatal)",
            cleanupError,
          );
        }
      }

      await this.options.saveSettings();
      new Notice("Metadata reverted to plugin default location");
    } catch (error) {
      storageError("Metadata revert failed", error);
      // Restore mode on error (no partial state)
      this.settings.metadataStorageMode = "vault-location";
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      new Notice(`Revert failed: ${errorMessage}`);
      throw error;
    }
  }
}
