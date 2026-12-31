import {
  App,
  Plugin,
  Notice,
  WorkspaceLeaf,
  Platform,
  requireApiVersion,
  TFolder,
  normalizePath,
  type Command,
  type ObsidianProtocolData,
} from "obsidian";

import {
  getSettingManager,
  openSettingsOnTop,
} from "./src/utils/settings-manager";

import {
  RssDashboardSettings,
  FreshRssConnectionStatus,
  DEFAULT_SETTINGS,
  Feed,
  FeedItem,
  FeedMetadata,
  FeedRefreshState,
  FeedKeywordRulesSettings,
  KeywordFilterRule,
  FeedIngestionCandidate,
  FeedIngestionOptions,
  FeedIngestionResult,
  ArticleContentFirst,
  FeedEncoding,
  FeedShardHealth,
  SettingsLoadIssue,
} from "./src/types/types";
import { RssDashboardSettingTab } from "./src/settings/settings-tab";
import type { NativePageName } from "./src/settings/tab-names";
import {
  RssDashboardView,
  RSS_DASHBOARD_VIEW_TYPE,
} from "./src/views/dashboard-view";
import {
  DiscoverRedirectView,
  OLD_DISCOVER_VIEW_TYPES,
} from "./src/views/discover-redirect-view";
import {
  playInOpenReader,
  ReaderView,
  RSS_READER_VIEW_TYPE,
} from "./src/views/reader-view";
import { FeedParser, retentionProtectionsOf } from "./src/services/feed-parser";
import { ArticleDeletionService } from "./src/services/article-deletion-service";
import { noteListedArticles } from "./src/services/deleted-articles";
import { DeviceRecentlyDeletedStore } from "./src/services/recently-deleted-store";
import { saveDeletedArticlesCopy } from "./src/services/deleted-articles-copy";
import { deleteWithUndo, undoLastDelete } from "./src/views/article-deletion";
import { feedProxyFromSettings } from "./src/utils/proxy-utils";
import { ArticleLoad } from "./src/services/article-load";
import { ArticleSaver } from "./src/services/article-saver";
import { createPlaybackRecords } from "./src/services/create-playback-records";
import {
  PlaybackQueueService,
  queuedMediaKind,
} from "./src/services/playback-queue-service";
import type { ShowPlayerItemMenu } from "./src/views/queue-playback";
import { RSS_QUEUE_VIEW_TYPE } from "./src/views/queue-tab";
import { QueueTabView } from "./src/views/queue-tab-view";
import { addQueueMenuItems, showQueueItemMenu } from "./src/views/queue-view";
import { BackupService } from "./src/services/backup-service";
import { AutoBackupCoordinator } from "./src/services/auto-backup-coordinator";
import { FullBackupScheduler } from "./src/services/full-backup-scheduler";
import { FolderService } from "./src/services/folder-service";
import {
  FeedStorageRepository,
  type FeedLocalStorageAddress,
  type FeedStorageStatus,
  type PersistSettingsOptions,
  type RepairPreview,
  type RepairResult,
  MigrationDestinationConflictError,
} from "./src/services/feed-storage-repository";
import {
  migrateDeprecatedVaultToV2,
  type DeprecatedStorageMode,
  type DeprecatedVaultSnapshot,
  type StartupRecordWriter,
  type V2MigrationWriter,
} from "./src/services/feed-storage-importer";
import {
  ImportExportService,
  type ImportConfirmation,
  type ImportDecision,
  type ImportResult,
} from "./src/services/import-export-service";
import { importFailureNotice } from "./src/services/import-confirmation-model";
import { findListReplacedByMove } from "./src/services/existing-feed-list";
import { ImportConfirmationModal } from "./src/settings/modals/import-confirmation-modal";
import { ConfirmActionModal } from "./src/settings/modals/settings-modals";
import type {
  UserStateRecovery,
  UserStateRestoreSource,
} from "./src/services/user-state-store";
import {
  saveExportToVault,
  type ExportBlobResult,
} from "./src/utils/export-utils";
import { BackgroundImportService } from "./src/services/background-import-service";
import { FeedRefreshScheduler } from "./src/services/feed-refresh-scheduler";
import {
  IMPORT_ANNOUNCEMENT_EVENT,
  importBatchCompletedMessage,
  importBatchStartedMessage,
  hasImportFailures,
  importBatchFailureMessage,
  importBatchStoppedMessage,
} from "./src/services/import-announcements";
import { REFRESH_ANNOUNCEMENT_EVENT } from "./src/services/refresh-announcements";
import { createLiveRegion } from "./src/utils/live-region";
import { OpmlManager } from "./src/services/opml-manager";
import { PreviewImageCache } from "./src/services/preview-image-cache";
import {
  PageCoverImageService,
  createPageCoverFetch,
  type PageCoverImageResult,
} from "./src/services/page-cover-image-service";
import {
  FeedOperationTracker,
  IMPORT_RUNNING_NOTICE,
} from "./src/services/feed-operation-tracker";
import {
  FeedRefreshRunner,
  type FeedRefreshIntent,
} from "./src/services/feed-refresh-runner";
import { FeedSubscriptionService } from "./src/services/feed-subscription-service";
import { KeywordAutoReadService } from "./src/services/keyword-auto-read-service";
import { SettingsImportApplier } from "./src/services/settings-import-applier";
import { SettingsStore } from "./src/services/settings-store";
import {
  planLegacyCleanup,
  planOrphanCleanup,
  runLegacyCleanup,
  runOrphanCleanup,
  type CleanupSource,
} from "./src/services/storage-cleanup";
import {
  checkShardStorage,
  type StorageHealthResult,
} from "./src/services/storage-health-check";
import { TagChipRadiusSync } from "./src/services/tag-chip-radius-sync";
import {
  UriActionHandler,
  type AddFeedUriRequest,
} from "./src/services/uri-action-handler";
import { canPullFreshRss } from "./src/services/freshrss-connection-manager";
import {
  FreshRssConnectionSetup,
  type FreshRssTwoWayComparison,
} from "./src/services/freshrss-connection-setup";
import { FreshRssNormalRefresh } from "./src/services/freshrss-normal-refresh";
import {
  createFreshRssTwoWaySync,
  type FreshRssTwoWaySync,
} from "./src/services/freshrss-two-way-sync";
import type {
  FreshRssSyncOutcome,
  FreshRssSyncOwner,
} from "./src/services/freshrss-sync-coordinator";
import { getMetadataPath } from "./src/services/metadata-location";

import { ImportOpmlModal } from "./src/modals/import-opml-modal";
import { ImportStarredModal } from "./src/modals/import-starred-modal";
import { AddFeedModal } from "./src/modals/feed-manager/add-feed-modal";
import { StorageMigrationModal } from "./src/modals/storage-migration-modal";
import {
  defaultMigrationFolder,
  matchExistingFolderCase,
  migrationFolderProblem,
  toMigrationDestination,
  type MigrationSource,
} from "./src/services/migration-destination";
import {
  resolveFeedStorageFolder,
  resolveMetadataFolder,
  resolveBackupFolder,
} from "./src/services/storage-defaults";
import {
  AutoReadRuleConfirmModal,
  type AutoReadRuleMode,
} from "./src/modals/auto-read-rule-confirm-modal";
import { WhatsNewModal } from "./src/modals/whats-new-modal";
import { ShortcutHelpModal } from "./src/modals/shortcut-help-modal";
import { ReaderSettingsModal } from "./src/modals/reader-settings-modal";
import { isDeprecatedStorageMode } from "./src/utils/storage-deprecation-prompt";
import { cloneJson } from "./src/services/storage-json";
import { decideWhatsNew } from "./src/utils/whats-new";
import {
  getReleaseNoteForVersion,
  hasExactReleaseNoteForVersion,
} from "./src/release-notes";
import {
  FACTORY_RESET_LOCAL_STORAGE_KEYS,
  migrateSettings,
} from "./src/utils/settings-loader";
import {
  isArticleStateOnlyUpdate,
  resolvePlaybackTarget,
  snapshotArticleFields,
  type ArticleStateChange,
} from "./src/utils/article-update";
import {
  articleStateChanges,
  articleStateJournalChanges,
  savedAssociationJournalChanges,
} from "./src/services/article-state-journal";
import { applyAutomaticArticleTags } from "./src/utils/tag-utils";
import {
  getGlobalRefreshInterval,
  toggleSidebarCollapsed,
} from "./src/utils/mobile-settings";
import { ProxyCheckStore } from "./src/utils/proxy-check";
import { registerPaletteCommands } from "./src/commands/palette-commands";
import {
  openPodcastTimestamp,
  registerPodcastTimestampCommand,
  registerPodcastTimestampLinks,
} from "./src/commands/podcast-timestamp-commands";
import {
  openYouTubeTimestamp,
  registerYouTubeTimestampCommand,
  registerYouTubeTimestampLinks,
} from "./src/commands/youtube-timestamp-commands";
import { VersionStatusBarFeature } from "./src/settings/version-status-bar";
import { SavedArticleAssociationService } from "./src/services/saved-article-association-service";
import { PodcastDownloadService } from "./src/services/podcast-download-service";
import { PodcastDeletionQueue } from "./src/services/podcast-deletion-queue";
import { PodcastDownloadRecordStore } from "./src/services/podcast-download-records";
import { PodcastDownloadRetention } from "./src/services/podcast-download-retention";

export interface FiltersUpdatedEventPayload {
  source: string;
  feedUrl?: string;
  timestamp: number;
}

function storageLog(_message: string, _details?: unknown): void {}

function storageError(
  _message: string,
  _error: unknown,
  _details?: unknown,
): void {}

type DesktopRequire = (moduleName: string) => unknown;
type DesktopShell = { openPath: (path: string) => Promise<string> };
type PathModuleLike = { join: (...paths: string[]) => string };
type VaultAdapterPathAccess = {
  getBasePath?: () => string;
  getFullPath?: (path: string) => string;
};
type LegacyLocalStorageApi = {
  loadLocalStorage?: (key: string) => unknown;
  removeLocalStorage?: (key: string) => void;
  saveLocalStorage?: (key: string, value: unknown) => void;
};
type LegacyPlaybackProgressEntry = {
  position: number;
  duration: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isLegacyPlaybackProgressEntry(
  value: unknown,
): value is LegacyPlaybackProgressEntry {
  return (
    isRecord(value) &&
    typeof value.position === "number" &&
    Number.isFinite(value.position) &&
    value.position >= 0 &&
    typeof value.duration === "number" &&
    Number.isFinite(value.duration) &&
    value.duration > 0
  );
}

function isDesktopShell(value: unknown): value is DesktopShell {
  return isRecord(value) && typeof value.openPath === "function";
}

function isPathModuleLike(value: unknown): value is PathModuleLike {
  return isRecord(value) && typeof value.join === "function";
}

function getRequireFunction(): DesktopRequire | undefined {
  const desktopWindow = window as Window & { require?: DesktopRequire };
  return typeof desktopWindow.require === "function"
    ? desktopWindow.require
    : undefined;
}

function getShellFromModule(value: unknown): DesktopShell | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  return isDesktopShell(value.shell) ? value.shell : undefined;
}

// Re-exported for backward compatibility with callers that import from main.ts
export type {
  FeedIngestionCandidate,
  FeedIngestionOptions,
} from "./src/types/types";

/** These show their page at once, with a loading message in it (#2093). */
const COMMANDS_THAT_OPEN_A_PAGE = new Set([
  "open-dashboard",
  "open-queue",
  "open-discover",
]);

export default class RssDashboardPlugin extends Plugin {
  private autoReadProcessing: Promise<void> = Promise.resolve();
  settings!: RssDashboardSettings;
  feedParser!: FeedParser;
  articleSaver!: ArticleSaver;
  private backupService!: BackupService;
  private readonly fullBackupScheduler: FullBackupScheduler;
  private isBundleImportRunning = false;
  private readonly autoBackupCoordinator: AutoBackupCoordinator;
  protected folderService!: FolderService;
  private importExportService!: ImportExportService;
  private backgroundImportService!: BackgroundImportService;
  public activeRefreshState = new Map<string, FeedRefreshState>();
  /** Storage-changing operations in flight (import, migration, repair). */
  private storageOperationDepth = 0;
  public settingTab: RssDashboardSettingTab | null = null;
  public versionStatusBar: VersionStatusBarFeature | null = null;
  /**
   * The last on-demand proxy check, for this session only (#1298). Held here
   * so the General page can redraw it after the user leaves and returns; it is
   * never persisted and nothing runs on its own.
   */
  public readonly proxyCheckStore = new ProxyCheckStore();
  private tagChipRadiusSync: TagChipRadiusSync | null = null;
  private readOnlySettingsBaseline: RssDashboardSettings | null = null;
  private whatsNewHandledThisSession = false;
  private startupRefreshTimeoutId: number | null = null;
  private autoRefreshScheduler: FeedRefreshScheduler | null = null;
  private readonly feedStorageRepository: FeedStorageRepository;
  private readonly settingsStore: SettingsStore;
  private readonly articleLoad = new ArticleLoad();
  private freshRssSetup: FreshRssConnectionSetup | null = null;
  private freshRssTwoWay: FreshRssTwoWaySync | null = null;
  private readonly uriActionHandler: UriActionHandler;
  private readonly feedOperationTracker: FeedOperationTracker;
  private readonly previewImageCache: PreviewImageCache;
  private readonly pageCoverImageService: PageCoverImageService;
  private readonly feedRefreshRunner: FeedRefreshRunner;
  private readonly feedSubscriptionService: FeedSubscriptionService;
  private readonly settingsImportApplier: SettingsImportApplier;
  private readonly savedArticleAssociationService =
    new SavedArticleAssociationService();
  public readonly podcastDownloadRecords: PodcastDownloadRecordStore;
  public readonly podcastDeletionQueue: PodcastDeletionQueue;
  public readonly podcastDownloadService: PodcastDownloadService;
  public readonly podcastDownloadRetention: PodcastDownloadRetention;
  public readonly playbackQueue = new PlaybackQueueService({
    getSettings: () => this.settings,
    saveSettings: () => this.saveSettings(),
    setRead: (item, read) => void this.updateArticleFromReader(item, { read }),
    setPosition: (item, position, duration) =>
      this.updatePlaybackProgress(
        item.feedUrl,
        item.guid,
        position,
        duration,
        true,
        item,
      ),
    isReadOnly: () => this.isStorageWriteBlocked,
    records: createPlaybackRecords({
      app: this.app,
      getSettings: () => this.settings,
      isReadOnly: () => this.isStorageWriteBlocked,
      getArticleSaver: () => this.articleSaver,
      onArticleSaved: (item) => this.onArticleSaved(item),
    }),
  });

  public readonly articleDeletion = new ArticleDeletionService({
    getSettings: () => this.settings,
    saveSettings: () => this.saveSettings(),
    isReadOnly: () => this.isStorageWriteBlocked,
    keepCopy: () => {
      if (this.settings.storageMode === "vault-shards-v2")
        saveDeletedArticlesCopy(this.app, this.settings);
    },
    sendReadStates: (changes) => void this.recordForFreshRss(changes),
    recentlyDeleted: new DeviceRecentlyDeletedStore(this.app),
  });

  constructor(app: App, manifest: ConstructorParameters<typeof Plugin>[1]) {
    super(app, manifest);
    this.podcastDownloadRecords = new PodcastDownloadRecordStore(app);
    this.podcastDeletionQueue = new PodcastDeletionQueue(app);
    this.podcastDownloadService = new PodcastDownloadService(
      app,
      () => this.getPodcastAudioFolder(),
      this.podcastDownloadRecords,
      this.podcastDeletionQueue,
      () => this.isStorageWriteBlocked,
    );
    this.podcastDownloadRetention = new PodcastDownloadRetention({
      app,
      getFolder: () => this.getPodcastAudioFolder(),
      getMedia: () => this.settings?.media,
      records: this.podcastDownloadRecords,
      downloads: this.podcastDownloadService,
      isReadOnlyStorage: () => this.isStorageWriteBlocked,
    });
    this.fullBackupScheduler = this.createFullBackupScheduler();
    this.autoBackupCoordinator = new AutoBackupCoordinator({
      writeSnapshot: () => this.backupService.backUpFeedList(),
      shouldWriteSnapshot: () =>
        !this.isStorageWriteBlocked &&
        Boolean(this.settings.autoBackup?.feedList),
      getTarget: () => resolveBackupFolder(this.settings.autoBackup?.folder),
      fullBackup: this.fullBackupScheduler,
    });
    this.feedStorageRepository = new FeedStorageRepository(app, {
      writeWrapper: (target, fn) =>
        this.settingsStore.writeMetadataFile(target.path, target.content, fn),
      onFileRead: (path, text) =>
        this.settingsStore.recordMetadataFileRead(path, text),
      onUserStateHealthChange: () => {
        void this.notifyRefreshStatusChanged();
      },
    });
    this.settingsStore = new SettingsStore(app, {
      manifest,
      feedStorageRepository: this.feedStorageRepository,
      autoBackupCoordinator: this.autoBackupCoordinator,
      getSettings: () => this.settings,
      setSettings: (settings) => {
        this.settings = settings;
      },
      loadData: () => this.loadData(),
      saveData: (data) => this.saveData(data),
      loadSettings: () => this.loadSettings(),
      saveSettings: (...args) => this.saveSettings(...args),
      migrateLegacySettings: () => this.migrateLegacySettings(),
      repairMissingFolderPathsForFeeds: (isDeletedFolder) =>
        this.repairMissingFolderPathsForFeeds(isDeletedFolder),
      hasFolderService: () => Boolean(this.folderService),
      hasBackupService: () => Boolean(this.backupService),
      bindSettingsBackedServices: () => this.bindSettingsBackedServices(),
      initializeSettingsBackedServices: () =>
        this.initializeSettingsBackedServices(),
      getAutoRefreshScheduler: () => this.autoRefreshScheduler,
      refreshDashboardViews: () => this.refreshDashboardViews(),
      refreshSettingTab: () => this.settingTab?.refresh(),
      clearMissingSavedArticlePaths: () =>
        this.savedArticleAssociationService.clearMissingRecordedPaths(
          this.settings.feeds,
        ),
      notifySavedArticleAssociationUpdates: async (updates) => {
        for (const update of updates) {
          await this.syncSavedArticleAssociationUpdate(
            update.feedUrl,
            update.guid,
          );
        }
      },
    });
    this.uriActionHandler = this.createUriActionHandler(manifest.id);
    this.feedOperationTracker = new FeedOperationTracker(app, {
      activeRefreshState: this.activeRefreshState,
      renderStatus: () => this.notifyRefreshStatusChanged(),
      renderSidebar: () => this.notifySidebarRefreshStatusChanged(),
      renderSidebarStatus: () => this.notifySidebarFeedStatusChanged(),
      onCancelled: () => this.autoRefreshScheduler?.deferGlobalRefresh(),
    });
    this.previewImageCache = new PreviewImageCache(app, {
      manifest,
      getSettings: () => this.settings,
      saveSettings: () => this.saveSettings(),
      isRefreshBatchRunning: () => this.feedOperationTracker.isRunning,
      getDashboardView: () => this.getActiveDashboardView(),
    });
    this.pageCoverImageService = new PageCoverImageService({
      fetchPage: createPageCoverFetch(() => this.settings),
    });
    this.feedRefreshRunner = new FeedRefreshRunner({
      feedOperationTracker: this.feedOperationTracker,
      previewImageCache: this.previewImageCache,
      getSettings: () => this.settings,
      isReadOnlyStorage: () => this.isStorageWriteBlocked,
      getFeedParser: () => this.feedParser,
      getBackgroundImportService: () => this.backgroundImportService,
      getAutoRefreshScheduler: () => this.autoRefreshScheduler,
      saveSettings: () => this.saveSettings(),
      settleSettingsLoad: () => this.settingsStore.settleLoadGate(),
      clearFeedShardHealth: (feed) => this.clearFeedShardHealth(feed),
      getActiveDashboardView: () => this.getActiveDashboardView(),
      autoQueue: (arrived) => this.playbackQueue.autoAdd(arrived),
      announce: (message) =>
        this.app.workspace.trigger(REFRESH_ANNOUNCEMENT_EVENT, message),
      refreshFeeds: (selectedFeeds, intent) =>
        this.refreshFeeds(selectedFeeds, intent),
    });
    this.feedSubscriptionService = new FeedSubscriptionService({
      feedOperationTracker: this.feedOperationTracker,
      previewImageCache: this.previewImageCache,
      getSettings: () => this.settings,
      isReadOnlyStorage: () => this.isStorageWriteBlocked,
      getFeedParser: () => this.feedParser,
      saveSettings: () => this.saveSettings(),
      ensureFolderExists: (folderPath, options) =>
        this.ensureFolderExists(folderPath, options),
      getActiveDashboardView: () => this.getActiveDashboardView(),
    });
    this.settingsImportApplier = new SettingsImportApplier({
      getSettings: () => this.settings,
      setSettings: (settings) => {
        this.settings = settings;
      },
      isSettingsLoadFailed: () => this.settingsLoadFailed,
      getFeedStorageRepository: () => this.feedStorageRepository,
      getMetadataSaveCallback: () => this.getMetadataSaveCallback(),
      runExclusiveImport: (run) => this.runExclusiveImport(run),
      saveSettings: (...args) => this.saveSettings(...args),
      migrateLegacySettings: () => this.migrateLegacySettings(),
      initializeSettingsBackedServices: () =>
        this.initializeSettingsBackedServices(),
      refreshSettingTab: () => this.settingTab?.refresh(),
      refreshDashboardViews: async () => {
        await this.refreshDashboardViews();
        await this.applyVideoFocusMode(this.settings.media.youtubeFocusMode);
      },
    });
  }

  /** Forwards to the settings store, which owns the load-failure flag. */
  private get settingsLoadFailed(): boolean {
    return this.settingsStore.settingsLoadFailed;
  }

  private set settingsLoadFailed(value: boolean) {
    this.settingsStore.settingsLoadFailed = value;
  }

  private getPodcastAudioFolder(): string {
    return (
      this.settings?.media?.podcastAudioFolder ??
      DEFAULT_SETTINGS.media.podcastAudioFolder ??
      "RSS Dashboard/Saved podcasts"
    );
  }

  private get wasNullSettingsLoad(): boolean {
    return this.settingsStore.wasNullSettingsLoad;
  }

  /**
   * Keeps the full backup from copying a bundle that may still be rolled back.
   * These imports do not save through the settings store, so the backups learn
   * of the new feeds here.
   */
  private async runBundleImport(run: () => Promise<void>): Promise<void> {
    this.isBundleImportRunning = true;
    try {
      await run();
    } finally {
      this.isBundleImportRunning = false;
    }
    try {
      await this.autoBackupCoordinator.recordPersistedChange();
    } catch (error) {
      console.error("[RSS Dashboard] Backup after import failed:", error);
    }
  }

  private createFullBackupScheduler(): FullBackupScheduler {
    return new FullBackupScheduler({
      isEnabled: () =>
        !this.isStorageWriteBlocked &&
        Boolean(this.settings.autoBackup?.fullBackup),
      write: () => this.backupService.backUpEverything(),
      onError: (error) => {
        console.error("[RSS Dashboard] Full backup failed:", error);
        new Notice(
          "Could not write the full backup. The last one is kept, and the plugin tries again later.",
        );
      },
    });
  }

  private initializeSettingsBackedServices(): void {
    this.bindSettingsBackedServices();
    // Import, reset and reload replace settings wholesale, so republish the radius.
    this.tagChipRadiusSync?.apply();
    this.backgroundImportService = new BackgroundImportService({
      // Forward to the current parser so a rebind after a settings reload
      // reaches an import that is already running.
      feedParser: {
        parseFeed: (url, existingFeed, options) =>
          this.feedParser.parseFeed(url, existingFeed, options),
      },
      getSettings: () => this.settings,
      getView: () => this.getActiveDashboardView(),
      saveSettings: () => this.saveSettings(),
      ensureFolderExists: (folder, opts) =>
        this.ensureFolderExists(folder, opts),
      addStatusBarItem: () => this.addStatusBarItem(),
      beginGlobalOperation: (total) => {
        const signal = this.feedOperationTracker.begin(total);
        if (signal) {
          this.app.workspace.trigger(
            IMPORT_ANNOUNCEMENT_EVENT,
            importBatchStartedMessage(total),
          );
        }
        return signal;
      },
      updateGlobalOperationProgress: (completed, total) =>
        this.feedOperationTracker.updateProgress(completed, total),
      endGlobalOperation: (signal) => this.feedOperationTracker.end(signal),
      trackOperation: () => this.feedOperationTracker.trackOperation(),
      isGlobalOperationCancelled: () => this.feedOperationTracker.isCancelled,
      isFreshRssLinkedFeed: (feed) =>
        this.getFreshRssNormalRefresh().isKnownLinked(feed),
      onFeedImported: (feed) => this.previewImageCache.warmFeed(feed),
      onImportQueueDrained: (summary) => {
        // One message per batch. A batch in which a feed's import failed or
        // timed out is reported on both surfaces — the Notice for sighted
        // users, the same workspace event the refresh announcements use for
        // screen readers — so neither stays silent (#1308). Import failures are
        // deliberately not part of the refresh run tally; this is their own
        // report.
        if (hasImportFailures(summary)) {
          const message = importBatchFailureMessage(summary);
          new Notice(message);
          this.app.workspace.trigger(IMPORT_ANNOUNCEMENT_EVENT, message);
          return;
        }
        const message = importBatchCompletedMessage(summary);
        new Notice(message);
        this.app.workspace.trigger(IMPORT_ANNOUNCEMENT_EVENT, message);
      },
      onImportQueueCancelled: () =>
        this.app.workspace.trigger(
          IMPORT_ANNOUNCEMENT_EVENT,
          importBatchStoppedMessage(),
        ),
    });
  }

  /**
   * Rebuild the services that hold the settings object, or parts of it, so
   * they follow a reassigned `this.settings`. BackgroundImportService is left
   * alone because replacing it would drop a running import's queue.
   */
  private bindSettingsBackedServices(): void {
    this.feedParser = new FeedParser(
      this.settings.display,
      this.settings.availableTags,
      this.settings.media,
      () => this.settings.folders,
      () => feedProxyFromSettings(this.settings),
      () => retentionProtectionsOf(this.settings),
      () => this.settings.useFirstSeenDateFallback,
      (feed, listedKeys) => noteListedArticles(this.settings, feed, listedKeys),
    );
    this.articleSaver = new ArticleSaver(
      this.app,
      () => this.settings.articleSaving,
      undefined,
      () => this.settings.useFirstSeenDateFallback,
      () => this.settings.feeds,
      () => this.isStorageWriteBlocked,
    );
    this.importExportService = new ImportExportService({
      settings: this.settings,
      isMobile: Platform.isMobileApp,
      saveToVault: (blob, filename) =>
        saveExportToVault(this.app, blob, filename),
      getPortableDataBundle: () => this.getPortableDataBundle(),
      importPortableDataBundle: (bundle) =>
        this.runBundleImport(() =>
          this.settingsImportApplier.applyPortableDataBundleImport(bundle),
        ),
      getFeedBundle: () => this.getFeedBundle(),
      importFeedBundle: (bundle) =>
        this.runBundleImport(() =>
          this.settingsImportApplier.applyFeedBundleImport(bundle),
        ),
      getSettingsBundle: () => this.getSettingsBundle(),
      importSettingsBundle: (bundle) =>
        this.settingsImportApplier.applySettingsBundleImport(bundle),
      importUserPreferences: (preferences, kind) =>
        this.settingsImportApplier.applyUserPreferencesImport(
          preferences,
          kind,
        ),
      importLegacyData: (data) =>
        this.settingsImportApplier.applyLegacyDataImport(data),
      confirmImport: (confirmation) => this.confirmImport(confirmation),
      isStorageWriteBlocked: () => this.isStorageWriteBlocked,
      getUnloadedFeedCount: () => this.getUnloadedShardFeedCount(),
      resolveStorageTarget: (current, incoming) =>
        this.feedStorageRepository.resolveImportStorageTarget(
          current,
          incoming,
        ),
    });
    this.backupService = new BackupService({
      app: this.app,
      getSettings: () => this.settings,
      getBundle: () =>
        this.settingsStore.isDataSettled &&
        !this.isBundleImportRunning &&
        !this.isUserStateUnreadable &&
        this.getUnloadedShardFeedCount() === 0
          ? this.getPortableDataBundle()
          : null,
    });
    this.folderService = new FolderService(this.settings);
  }

  public resolveCachedImageUrl(remoteUrl: string): string | null {
    return this.previewImageCache.resolveCachedUrl(remoteUrl);
  }

  /**
   * Reads the article page's declared cover image for the manual dashboard
   * action (#1314). Shares one request per link while one is in flight.
   */
  public fetchPageCoverImage(link: string): Promise<PageCoverImageResult> {
    return this.pageCoverImageService.fetch(link);
  }

  /** Caches a just-fetched cover image immediately (#1314). */
  public warmCoverImage(remoteUrl: string): void {
    void this.previewImageCache.warmUrl(remoteUrl);
  }

  public getImageCacheSizeBytes(): number {
    return this.previewImageCache.getSizeBytes();
  }

  public onImageCacheChanged(listener: () => void): () => void {
    return this.previewImageCache.onChange(listener);
  }

  public setImageCacheLimit(
    limitMiB: number,
    unlimited: boolean,
  ): Promise<void> {
    return this.previewImageCache.setLimit(limitMiB, unlimited);
  }

  public clearImageCache(): Promise<{ cleared: number; failed: number }> {
    return this.previewImageCache.clear();
  }

  public removeCachedImagesForDeletedFeed(feed: Feed): Promise<void> {
    return this.previewImageCache.forgetFeed(feed);
  }

  public setImageCachingEnabled(enabled: boolean): Promise<void> {
    return this.previewImageCache.setEnabled(enabled);
  }

  private cloneFactoryResetFolders(
    folders: RssDashboardSettings["folders"],
    timestamp: number,
  ): RssDashboardSettings["folders"] {
    return folders.map((folder) => ({
      ...folder,
      subfolders: this.cloneFactoryResetFolders(
        folder.subfolders ?? [],
        timestamp,
      ),
      createdAt: timestamp,
      modifiedAt: timestamp,
    }));
  }

  private buildFactoryResetSettings(): RssDashboardSettings {
    const settings = JSON.parse(
      JSON.stringify(DEFAULT_SETTINGS),
    ) as RssDashboardSettings;
    const timestamp = Date.now();

    settings.folders = this.cloneFactoryResetFolders(
      DEFAULT_SETTINGS.folders,
      timestamp,
    );

    return settings;
  }

  private clearFactoryResetLocalStorage(): void {
    const appWithLocalStorage = this.app as unknown as {
      removeLocalStorage?: (key: string) => void;
      saveLocalStorage?: (key: string, value: unknown) => void;
    };

    for (const key of FACTORY_RESET_LOCAL_STORAGE_KEYS) {
      if (typeof appWithLocalStorage.removeLocalStorage === "function") {
        appWithLocalStorage.removeLocalStorage(key);
        continue;
      }

      if (typeof appWithLocalStorage.saveLocalStorage === "function") {
        appWithLocalStorage.saveLocalStorage(key, null);
      }
    }
  }

  /** Backward-compatible getter so sidebar and tests can read the import queue */
  public get backgroundImportQueue(): FeedMetadata[] {
    return this.backgroundImportService?.backgroundImportQueue ?? [];
  }

  /** Backward-compatible setter so tests can pre-populate the import queue */
  public set backgroundImportQueue(value: FeedMetadata[]) {
    if (this.backgroundImportService) {
      this.backgroundImportService.backgroundImportQueue = value;
    }
  }

  /** Backward-compatible accessor so test assertions can read import state */
  private get isBackgroundImporting(): boolean {
    return this.backgroundImportService?.isBackgroundImporting ?? false;
  }

  private ensureAutoRefreshScheduler(): FeedRefreshScheduler {
    if (!this.autoRefreshScheduler) {
      this.autoRefreshScheduler = new FeedRefreshScheduler({
        getFeeds: () => this.settings.feeds,
        getGlobalIntervalMinutes: () => getGlobalRefreshInterval(this.settings),
        getLastGlobalRefreshCompletedAt: () =>
          this.settings.lastGlobalRefreshCompletedAt,
        getLastFreshRssPullAttemptAt: () =>
          this.settings.freshRss?.lastPullAttemptAt ?? 0,
        hasConnectedFreshRss: () =>
          canPullFreshRss(this.settings.freshRss?.status),
        isBatchRunning: () =>
          this.feedOperationTracker.isRunning ||
          this.feedOperationTracker.isPaused,
        requestGlobalRefresh: async (feeds, pollFreshRss) =>
          await this.refreshFeeds(
            feeds,
            pollFreshRss ? "scheduled" : "scheduled-direct",
          ),
        requestDueFeeds: async (feeds) => await this.refreshFeeds(feeds, "due"),
        isStorageWriteBlocked: () => this.isStorageWriteBlocked,
      });
    }

    return this.autoRefreshScheduler;
  }

  /**
   * Entry point for the What's New popup. Runs once per session, and only
   * once the dashboard view is the active tab, so a restored background pane
   * never interrupts an Obsidian launch the user is not using the plugin in.
   */
  public maybeShowWhatsNewForActiveDashboard(): void {
    if (this.whatsNewHandledThisSession || this.articleLoad.isLoading) {
      return;
    }
    if (!this.settings) {
      return;
    }
    if (!this.app.workspace.getActiveViewOfType(RssDashboardView)) {
      return;
    }

    this.whatsNewHandledThisSession = true;
    void this.maybeShowWhatsNew();
  }

  /**
   * Shows a due curated release note. Skipped on a null settings load (a
   * genuine fresh install, or a synced vault whose data.json has not arrived
   * yet) and on a failed load, because both cases would write
   * `lastShownVersion` into settings that are not the user's real data.
   */
  private async maybeShowWhatsNew(): Promise<void> {
    if (!this.settings || this.wasNullSettingsLoad || this.settingsLoadFailed) {
      return;
    }

    const note = getReleaseNoteForVersion(this.manifest.version);
    const decision = decideWhatsNew({
      currentVersion: this.manifest.version,
      lastShownVersion: this.settings.lastShownVersion,
      hasNote: note !== null,
      hasExactPatchNote: hasExactReleaseNoteForVersion(this.manifest.version),
    });

    if (decision.shouldShow && note) {
      new WhatsNewModal(this.app, this.manifest.version, note).open();
    }

    if (
      decision.nextLastShownVersion !== undefined &&
      decision.nextLastShownVersion !== this.settings.lastShownVersion
    ) {
      this.settings.lastShownVersion = decision.nextLastShownVersion;
      await this.saveSettings();
    }
  }

  /** True while Obsidian is open but the stored articles are still loading. */
  public get areArticlesLoading(): boolean {
    return this.articleLoad.isLoading;
  }

  /** Runs `action` now, or once the stored articles are loaded (#2093). */
  public whenArticlesLoaded(action: () => void): void {
    this.articleLoad.whenLoaded(action);
  }

  /**
   * The dashboards that can be drawn. While the articles load there are none:
   * an open tab shows a loading message and sets itself up afterwards.
   */
  private getLoadedDashboardLeaves(): WorkspaceLeaf[] {
    if (this.articleLoad.isLoading) return [];
    return this.app.workspace.getLeavesOfType(RSS_DASHBOARD_VIEW_TYPE);
  }

  public async getActiveDashboardView(): Promise<RssDashboardView | null> {
    const leaves = this.getLoadedDashboardLeaves();
    for (const leaf of leaves) {
      if (requireApiVersion("1.7.2")) {
        await leaf.loadIfDeferred();
      }
      const view = leaf.view;
      if (view instanceof RssDashboardView) {
        return view;
      }
    }
    return null;
  }

  /** With `keepOffer`, a list that offers late articles does not move (#2364). */
  public async refreshDashboardViews(keepOffer = false): Promise<void> {
    this.playbackQueue.notify();
    const leaves = this.getLoadedDashboardLeaves();
    for (const leaf of leaves) {
      if (requireApiVersion("1.7.2")) {
        await leaf.loadIfDeferred();
      }
      const view = leaf.view;
      if (view instanceof RssDashboardView) {
        if (keepOffer) view.refreshUnlessOffering();
        else view.refresh();
      }
    }
    for (const leaf of this.app.workspace.getLeavesOfType(
      RSS_READER_VIEW_TYPE,
    )) {
      // A deferred Reader renders its banner from current storage when it loads.
      if (leaf.view instanceof ReaderView)
        leaf.view.syncStorageReadOnlyBanner();
    }
  }

  /** Updates only refresh affordances so active work never resets article scroll. */
  private async notifyRefreshStatusChanged(): Promise<void> {
    const leaves = this.getLoadedDashboardLeaves();
    for (const leaf of leaves) {
      if (requireApiVersion("1.7.2")) {
        await leaf.loadIfDeferred();
      }
      const view = leaf.view;
      if (view instanceof RssDashboardView) {
        view.refreshSidebarOnly();
        view.refreshFilterStatusBarOnly();
      }
    }
  }

  /** Updates navigation affordances without rebuilding dashboard content. */
  private async notifySidebarRefreshStatusChanged(): Promise<void> {
    const leaves = this.getLoadedDashboardLeaves();
    for (const leaf of leaves) {
      if (requireApiVersion("1.7.2")) {
        await leaf.loadIfDeferred();
      }
      const view = leaf.view;
      if (view instanceof RssDashboardView) {
        view.refreshSidebarOnly();
      }
    }
  }

  /** Applies per-feed refresh status in place, so open sidebars keep scrolling. */
  private async notifySidebarFeedStatusChanged(): Promise<void> {
    const leaves = this.getLoadedDashboardLeaves();
    for (const leaf of leaves) {
      if (requireApiVersion("1.7.2")) {
        await leaf.loadIfDeferred();
      }
      const view = leaf.view;
      if (view instanceof RssDashboardView) {
        view.refreshSidebarStatusOnly();
      }
    }
  }

  public get isUserStateUnreadable(): boolean {
    return this.feedStorageRepository.isUserStateUnreadable();
  }

  public get isShardFolderHiddenFromSync(): boolean {
    return this.feedStorageRepository.isShardFolderHiddenFromSync();
  }

  public get isMultiFeedRefreshActive(): boolean {
    return this.feedOperationTracker.isRunning;
  }

  public get isGlobalRefreshCancellable(): boolean {
    return this.feedOperationTracker.isCancellable;
  }

  public get globalRefreshProgress(): { completed: number; total: number } {
    return this.feedOperationTracker.progress;
  }

  /**
   * The refresh runner's monotonic attempt count (#1353). Dashboard views read
   * it read-only to keep a dismissed error icon hidden until the next attempt.
   */
  public get refreshAttemptGeneration(): number {
    return this.feedRefreshRunner.refreshAttemptGeneration;
  }

  public cancelGlobalRefresh(): void {
    this.feedOperationTracker.cancel();
  }

  public notifyFiltersUpdated(payload: FiltersUpdatedEventPayload): void {
    this.app.workspace.trigger("rss-dashboard:filters-updated", payload);
    void this.enqueueAutoReadProcessing();
  }

  public async chooseAutoReadMode(
    rule: KeywordFilterRule,
    feed?: Feed,
    feedRules?: FeedKeywordRulesSettings,
  ): Promise<AutoReadRuleMode> {
    const unreadCount = KeywordAutoReadService.countCurrentUnreadMatches(
      this.settings,
      rule,
      feed,
      feedRules,
    );
    if (unreadCount === 0) return "current-and-future";
    return new AutoReadRuleConfirmModal(this.app, unreadCount).choose();
  }

  private enqueueAutoReadProcessing(): Promise<void> {
    if (this.isStorageWriteBlocked) return Promise.resolve();
    const run = this.autoReadProcessing.then(async () => {
      const updates = KeywordAutoReadService.planUpdates(this.settings);
      for (const update of updates) {
        await this.updateArticle(
          update.guid,
          update.feedUrl,
          update.changes,
          false,
        );
      }
      if (updates.length > 0) {
        await this.flushPendingWrites();
        await this.refreshDashboardViews(true);
      }
    });
    this.autoReadProcessing = run.catch((error: unknown) => {
      console.error(
        "[RSS Dashboard] Failed to mark hidden items as read:",
        error,
      );
    });
    return this.autoReadProcessing;
  }

  /**
   * The focused Reader when one is active, else the first open Reader. Several
   * Readers can be open at once (a playing podcast keeps its own), so the
   * first leaf is not necessarily the one the user is working in.
   */
  public async getActiveReaderView(): Promise<ReaderView | null> {
    const focused = this.app.workspace.getActiveViewOfType(ReaderView);
    if (focused) return focused;
    const leaves = this.app.workspace.getLeavesOfType(RSS_READER_VIEW_TYPE);
    for (const leaf of leaves) {
      if (requireApiVersion("1.7.2")) {
        await leaf.loadIfDeferred();
      }
      const view = leaf.view;
      if (view instanceof ReaderView) {
        return view;
      }
    }
    return null;
  }

  /**
   * Visits every open Reader and dashboard, the two views that own a podcast
   * player. Shared by the media settings that apply to open players.
   */
  private async forEachPlayerHostView(
    run: (view: ReaderView | RssDashboardView) => void,
  ): Promise<void> {
    const types = [RSS_READER_VIEW_TYPE, RSS_DASHBOARD_VIEW_TYPE];
    for (const type of types) {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        if (requireApiVersion("1.7.2")) {
          await leaf.loadIfDeferred();
        }
        const view = leaf.view;
        if (view instanceof ReaderView || view instanceof RssDashboardView) {
          run(view);
        }
      }
    }
  }

  /** Applies reader formatting to every open Reader and Dashboard view. */
  public async applyReaderFormatToOpenViews(): Promise<void> {
    await this.forEachPlayerHostView((view) => {
      try {
        if (view instanceof ReaderView) {
          const readerView = view as unknown as {
            applyReaderFormat?: () => void;
          };
          readerView.applyReaderFormat?.();
        } else {
          view.applyInlineReaderFormat();
        }
      } catch {
        // Best-effort refresh for settings-driven format changes.
      }
    });
  }

  public async applyVideoFocusMode(hide: boolean): Promise<void> {
    await this.forEachPlayerHostView((view) => view.setVideoFocusMode(hide));
  }

  /**
   * Flips Video Focus mode, applies it to every open Reader and dashboard,
   * persists it, refreshes an open settings tab, and announces the new state.
   * The palette command and the `Shift+F` keymap action both delegate here, so
   * they stay in step with the Settings → Media toggle (#1538).
   */
  public async toggleVideoFocusMode(): Promise<boolean> {
    const hide = !this.settings.media.youtubeFocusMode;
    this.settings.media.youtubeFocusMode = hide;
    await this.applyVideoFocusMode(hide);
    await this.saveSettings();
    this.settingTab?.refresh();
    new Notice(hide ? "Video focus mode on" : "Video focus mode off");
    return hide;
  }

  /**
   * Applies the chapter-marker setting to every open Reader and dashboard so
   * a player already on screen updates without reloading.
   */
  public async applyPodcastChapterMarkers(enabled: boolean): Promise<void> {
    await this.forEachPlayerHostView((view) =>
      view.setPodcastChapterMarkers(enabled),
    );
  }

  /**
   * Flips podcast chapter markers, applies the change to every open player,
   * persists it, refreshes an open settings tab, and announces the new state.
   * The palette command and the Settings → Media toggle share this path.
   */
  public async togglePodcastChapterMarkers(): Promise<boolean> {
    const enabled = !this.settings.media.showPodcastChapterMarkers;
    this.settings.media.showPodcastChapterMarkers = enabled;
    await this.applyPodcastChapterMarkers(enabled);
    await this.saveSettings();
    this.settingTab?.refresh();
    new Notice(enabled ? "Chapter markers on" : "Chapter markers off");
    return enabled;
  }

  /**
   * Applies the sleep timer band setting to every open Reader and dashboard so
   * a player already on screen updates without reloading.
   */
  public async applyPodcastSleepTimerBand(enabled: boolean): Promise<void> {
    await this.forEachPlayerHostView((view) =>
      view.setPodcastSleepTimerBand(enabled),
    );
  }

  public async refreshOpenTagColorViews(): Promise<void> {
    const dashboardLeaves = this.getLoadedDashboardLeaves();
    for (const leaf of dashboardLeaves) {
      if (requireApiVersion("1.7.2")) {
        await leaf.loadIfDeferred();
      }
      const view = leaf.view;
      if (view instanceof RssDashboardView) {
        view.refreshTagColors();
      }
    }

    const readerLeaves =
      this.app.workspace.getLeavesOfType(RSS_READER_VIEW_TYPE);
    for (const leaf of readerLeaves) {
      if (requireApiVersion("1.7.2")) {
        await leaf.loadIfDeferred();
      }
      const view = leaf.view;
      if (view instanceof ReaderView) {
        view.refreshTagColors();
      }
    }
  }

  public async performFactoryReset(): Promise<void> {
    if (this.isStorageWriteBlocked) return;
    const resetSettings = this.buildFactoryResetSettings();
    this.settings = resetSettings;
    this.feedOperationTracker.markIdle();
    this.initializeSettingsBackedServices();
    this.clearFactoryResetLocalStorage();

    await this.saveSettings();

    const dashboardView = await this.getActiveDashboardView();
    if (dashboardView) {
      dashboardView.refresh();
    }

    if (this.settingTab) {
      this.settingTab.refresh();
    }

    new Notice("Restored plugin to factory defaults.");
  }

  /**
   * Opens the plugin's settings, where the native Tags page is listed.
   *
   * Uses an internal Obsidian API (app.setting) as there is no public API for this.
   * If Obsidian adds a public API, migrate this logic to use it.
   */
  public async openTagsSettings(): Promise<void> {
    const setting = getSettingManager(this.app);
    if (setting) {
      openSettingsOnTop(setting);
      setting.openTabById(this.manifest.id);
      if (this.settingTab) {
        this.settingTab.openNativePage("Tags");
      }
    }
  }

  /**
   * Opens one of the plugin's settings pages.
   *
   * Uses an internal Obsidian API (app.setting) as there is no public API for this.
   * If Obsidian adds a public API, migrate this logic to use it.
   */
  public async openSettingsToTab(pageName: NativePageName): Promise<void> {
    const setting = getSettingManager(this.app);
    if (setting) {
      openSettingsOnTop(setting);
      setting.openTabById(this.manifest.id);
      if (this.settingTab) {
        this.settingTab.openNativePage(pageName);
      }
    }
  }

  /** The Reader preferences, reached from the Dashboard reader and Reader view. */
  public openReaderSettingsModal(): void {
    new ReaderSettingsModal(this).open();
  }

  /**
   * Opens the keyboard shortcut reference modal. Reached from the command
   * palette, the Settings → General row, the dashboard header menu, and `?`.
   */
  public openShortcutHelp(): void {
    new ShortcutHelpModal(this.app, this.settings).open();
  }

  private mountImportAnnouncer(): void {
    const region = createLiveRegion(
      this.app.workspace.rootSplit?.doc?.body ?? activeDocument.body,
      "rss-dashboard-import-announcer",
    );
    this.register(() => region.el.remove());
    this.registerEvent(
      (
        this.app.workspace as unknown as {
          on: (name: string, callback: (message: string) => void) => unknown;
        }
      ).on(IMPORT_ANNOUNCEMENT_EVENT, (message: string) => {
        region.announce(message);
      }) as never,
    );
  }

  async onload() {
    this.mountImportAnnouncer();
    // Obsidian waits for this method, so it waits only for the settings. The
    // articles load behind it, and finishStartup() goes on from there (#2093).
    const load = this.articleLoad.start((onSettingsRead) =>
      this.loadSettings(onSettingsRead),
    );
    await load.settingsRead;
    this.tagChipRadiusSync = new TagChipRadiusSync({
      workspace: this.app.workspace,
      getRadius: () => this.settings.display.tagChipRadius,
      registerEvent: (ref) => this.registerEvent(ref),
    });
    this.tagChipRadiusSync.start();
    this.versionStatusBar = new VersionStatusBarFeature({
      version: this.manifest.version,
      enabled: this.settings.display.showVersionInStatusBar,
      addStatusBarItem: Platform.isMobile
        ? undefined
        : () => this.addStatusBarItem(),
      openDashboard: () => this.activateView(),
      saveEnabled: async (enabled) => {
        this.settings.display.showVersionInStatusBar = enabled;
        await this.saveSettings();
      },
      addCommand: (command) => this.addCommand(command),
    });
    this.settingsStore.registerVaultMetadataChangeListeners(
      (ref) => this.registerEvent(ref),
      (file, oldPath, isFolder) => {
        this.followPodcastDownloadRename(oldPath, file.path);
        this.whenArticlesLoaded(() =>
          this.handleSavedArticleVaultRename(file, oldPath, isFolder),
        );
      },
    );

    try {
      this.initializeSettingsBackedServices();
      this.registerSavedArticleDeleteListener();

      const autoRefreshScheduler = this.ensureAutoRefreshScheduler();

      this.scheduleStartupMediaProgressMigration();
      this.registerWhatsNewTriggers();
      this.registerProtocolHandler();
      this.registerViews();
      this.registerRibbonIconAndSettingTab();
      this.registerCommands();
      this.whenArticlesLoaded(() =>
        this.scheduleStartupRefresh(autoRefreshScheduler),
      );
    } catch (err: unknown) {
      this.reportStartupFailure(err);
    }
    const finished = load.ended.then(() => this.finishStartup());
    // Nothing is left to wait for, so what follows need not see a loading state.
    if (load.hasEnded()) await finished;
  }

  /** The part of the startup that needs the articles, or a failed load's result. */
  private async finishStartup(): Promise<void> {
    if (this.articleLoad.isAbandoned) return;
    try {
      // The load may have replaced lists that the services hold.
      this.bindSettingsBackedServices();
      this.tagChipRadiusSync?.apply();
      await this.previewImageCache.initialize();
      await this.repairMissingFolderPathsForFeeds();
    } catch (err: unknown) {
      this.reportStartupFailure(err);
    }
    this.articleLoad.finish();
    this.settingTab?.refresh();
  }

  private reportStartupFailure(err: unknown): void {
    if (err instanceof Error) {
      console.error("[RSS Dashboard] onload initialization failed:", err);
    } else {
      console.error(
        "[RSS Dashboard] onload initialization failed:",
        String(err),
      );
    }
    new Notice("Error initializing RSS Dashboard plugin.");
  }

  /** Commands wait for the articles; opening a page shows it loading instead. */
  addCommand(command: Command): Command {
    return super.addCommand(
      COMMANDS_THAT_OPEN_A_PAGE.has(command.id)
        ? command
        : this.articleLoad.guardCommand(command),
    );
  }

  private registerWhatsNewTriggers(): void {
    // What's New is gated on the dashboard being the active tab, unlike the
    // storage warning's own trigger. A restored session can already have the
    // dashboard active without an `active-leaf-change`, so check both.
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.maybeShowWhatsNewForActiveDashboard();
      }),
    );
    this.app.workspace.onLayoutReady(() => {
      this.whenArticlesLoaded(() => {
        this.maybeShowWhatsNewForActiveDashboard();
        void this.playbackQueue.records?.time.start();
        this.articleDeletion.forgetOldDeletes();
        void this.finishCarriedOverPodcastDeletions().catch(
          (error: unknown) => {
            console.error(
              "[RSS Dashboard] Could not finish carried-over podcast deletions:",
              error,
            );
          },
        );
      });
    });
  }

  /**
   * Finishes the queue a previous session left, then expires what grew old
   * while Obsidian was closed (#1915). The order is the point: the trash
   * forgets a file's download time, so a path flushed here is no longer a
   * retention candidate and only what genuinely remains gets aged. A trash that
   * fails still leaves the rule to run, because the two are independent.
   */
  private async finishCarriedOverPodcastDeletions(): Promise<void> {
    try {
      await this.podcastDownloadService.flushPendingDeletions();
    } finally {
      this.podcastDownloadRetention.sweep();
    }
  }

  private createUriActionHandler(pluginId: string): UriActionHandler {
    return new UriActionHandler({
      pluginId,
      openDashboard: () => this.activateView(),
      openAddFeed: (request) => this.openAddFeedFromUri(request),
      getDefaultRssFolder: () => this.settings.media.defaultRssFolder,
      openPodcastTimestamp: (timestamp) =>
        openPodcastTimestamp(this.app, this.settings.feeds, timestamp),
      openYouTubeTimestamp: (timestamp) =>
        openYouTubeTimestamp(this.app, this.settings.feeds, timestamp),
    });
  }

  private registerProtocolHandler(): void {
    this.registerObsidianProtocolHandler(
      this.manifest.id,
      (params: ObsidianProtocolData) => {
        void this.dispatchUriAction(params);
      },
    );
  }

  private registerViews(): void {
    this.registerView(
      RSS_DASHBOARD_VIEW_TYPE,
      (leaf) => new RssDashboardView(leaf, this),
    );

    for (const viewType of OLD_DISCOVER_VIEW_TYPES) {
      this.registerView(
        viewType,
        (leaf) =>
          new DiscoverRedirectView(leaf, viewType, () =>
            this.activateDiscoverView(),
          ),
      );
    }

    this.registerView(
      RSS_READER_VIEW_TYPE,
      (leaf) =>
        new ReaderView(
          leaf,
          () => this.settings,
          () => this.articleSaver,
          (item: FeedItem) => {
            void this.onArticleSaved(item);
          },
          (
            item: FeedItem,
            updates: Partial<FeedItem>,
            shouldRerender?: boolean,
          ) => {
            return this.updateArticleFromReader(item, updates, shouldRerender);
          },
          {
            saveSettings: () => this.saveSettings(),
            flushPendingWrites: () => this.flushPendingWrites(),
            onPlaybackProgress: (item, position, duration, flush) => {
              this.updatePlaybackProgress(
                item.feedUrl,
                item.guid,
                position,
                duration,
                flush,
                item,
              );
            },
            podcastDownloadService: this.podcastDownloadService,
            openReaderSettings: () => this.openReaderSettingsModal(),
            deleteArticle: (item, onDeleted) =>
              deleteWithUndo(this, [item], onDeleted),
            playbackQueue: this.playbackQueue,
            openQueue: () => void this.openQueue(),
            showPlayerItemMenu: (...args) =>
              void this.showPlayerItemMenu(...args),
            addQueueItems: (menu, item) => {
              if (!this.playbackQueue.canEdit() || !queuedMediaKind(item))
                return;
              addQueueMenuItems(
                menu,
                this.playbackQueue,
                item,
                () => void this.openQueue(),
              );
            },
          },
        ),
    );

    this.registerView(
      RSS_QUEUE_VIEW_TYPE,
      (leaf) =>
        new QueueTabView(leaf, {
          app: this.app,
          queue: this.playbackQueue,
          getSettings: () => this.settings,
          articles: this,
          play: (item) => void this.playFromQueueTab(item),
          openSettings: () => void this.openSettingsToTab("Media"),
          turnOnStatistics: async () => {
            this.settings.media.countPlayingTime = true;
            await this.saveSettings();
          },
          downloads: this.podcastDownloadService,
          isMobile: Platform.isMobile,
        }),
    );
  }

  /** Without a player on screen, the item opens where the dashboard puts it. */
  private async playFromQueueTab(item: FeedItem): Promise<void> {
    if (await playInOpenReader(this.app, this.playbackQueue, item)) return;
    await this.activateView();
    const dashboard = await this.getActiveDashboardView();
    await dashboard?.playFromQueue(this.playbackQueue, item);
  }

  private registerRibbonIconAndSettingTab(): void {
    this.addRibbonIcon("compass", "RSS Dashboard", () => {
      void this.activateView();
    });

    this.settingTab = new RssDashboardSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);
  }

  private registerCommands(): void {
    this.addCommand({
      id: "open-dashboard",
      name: "Open dashboard",
      icon: "compass",
      callback: () => {
        void this.activateView();
      },
    });

    this.addCommand({
      id: "open-queue",
      name: "Open queue",
      callback: () => {
        void this.openQueue();
      },
    });

    this.addCommand({
      id: "open-discover",
      name: "Open RSS Discover",
      // Not Discover's own compass, which is the dashboard's icon in the ribbon.
      icon: "telescope",
      callback: () => {
        void this.activateDiscoverView();
      },
    });

    this.addCommand({
      id: "refresh-feeds",
      name: "Refresh feeds",
      icon: "refresh-cw",
      callback: () => {
        this.cancelPendingStartupRefresh();
        void this.refreshFeeds();
      },
    });

    this.addCommand({
      id: "import-opml",
      name: "Import OPML/XML",
      callback: () => {
        new ImportOpmlModal(this.app, this).open();
      },
    });

    this.addCommand({
      id: "import-starred",
      name: "Import starred articles",
      callback: () => {
        new ImportStarredModal(this.app, this).open();
      },
    });

    this.addCommand({
      id: "export-opml",
      name: "Export OPML",
      callback: () => {
        void this.exportOpml();
      },
    });

    this.addCommand({
      id: "import-usersettings-json",
      name: "Import user preferences",
      callback: () => {
        this.importUserSettingsJson();
      },
    });

    this.addCommand({
      id: "export-usersettings-json",
      name: "Export user preferences",
      callback: () => {
        void this.exportUserSettingsJson();
      },
    });

    this.addCommand({
      id: "apply-feed-limits",
      name: "Apply feed limits to all feeds",
      callback: () => {
        void this.applyFeedLimitsToAllFeeds();
      },
    });

    this.addCommand({
      id: "toggle-sidebar",
      name: "Toggle sidebar",
      icon: "sidebar",
      checkCallback: (checking: boolean) => {
        const leaves = this.app.workspace.getLeavesOfType(
          RSS_DASHBOARD_VIEW_TYPE,
        );
        if (leaves.length > 0) {
          if (!checking) {
            void (async () => {
              const view = await this.getActiveDashboardView();
              if (view) {
                if (toggleSidebarCollapsed(this.settings)) {
                  await this.saveSettings();
                }
                view.render();
              }
            })();
          }
          return true;
        }
        return false;
      },
    });

    this.versionStatusBar?.registerCommand();
    registerPaletteCommands(this);
    registerPodcastTimestampCommand(this);
    registerPodcastTimestampLinks(this, async (timestamp) => {
      await this.articleLoad.untilLoaded();
      await openPodcastTimestamp(this.app, this.settings.feeds, timestamp);
    });
    registerYouTubeTimestampCommand(this);
    registerYouTubeTimestampLinks(this, async (timestamp) => {
      await this.articleLoad.untilLoaded();
      await openYouTubeTimestamp(this.app, this.settings.feeds, timestamp);
    });
  }

  private scheduleStartupMediaProgressMigration(): void {
    const workspaceWithLayoutReady = this.app
      .workspace as typeof this.app.workspace & {
      onLayoutReady?: (callback: () => void) => void;
    };

    if (typeof workspaceWithLayoutReady.onLayoutReady === "function") {
      workspaceWithLayoutReady.onLayoutReady(() => {
        this.whenArticlesLoaded(
          () => void this.migrateMediaProgressOnStartup(),
        );
      });
      return;
    }

    this.whenArticlesLoaded(() => void this.migrateMediaProgressOnStartup());
  }

  private scheduleStartupRefresh(
    autoRefreshScheduler: FeedRefreshScheduler,
  ): void {
    const delay = Number.isFinite(this.settings.startupRefreshDelaySeconds)
      ? this.settings.startupRefreshDelaySeconds
      : DEFAULT_SETTINGS.startupRefreshDelaySeconds;
    if (delay > 0) {
      this.startupRefreshTimeoutId = window.setTimeout(() => {
        this.startupRefreshTimeoutId = null;
        this.backgroundImportService.resumePendingImports();
        autoRefreshScheduler.start();
      }, delay * 1000);
    } else {
      this.backgroundImportService.resumePendingImports();
      autoRefreshScheduler.start();
    }
  }

  private async dispatchUriAction(params: ObsidianProtocolData): Promise<void> {
    await this.articleLoad.untilLoaded();
    return this.uriActionHandler.dispatch(params);
  }

  private async openAddFeedFromUri(request: AddFeedUriRequest): Promise<void> {
    await this.activateView();

    new AddFeedModal(
      this.app,
      this.settings.folders,
      async (addRequest) =>
        await this.addFeed(
          addRequest.title,
          addRequest.url,
          addRequest.folder,
          addRequest.autoDeleteDuration,
          addRequest.maxItemsLimit,
          addRequest.scanInterval,
          addRequest.feedKeywordRules,
          addRequest.customTemplate,
          addRequest.excludeFromRefresh,
          addRequest.customTags,
          {
            feedEncoding: addRequest.feedEncoding,
            articleContentFirst: addRequest.articleContentFirst,
          },
        ),
      () => {
        void this.refreshDashboardViews();
      },
      request.defaultFolder,
      this,
      request.url,
      request.title,
    ).open();
  }

  async activateView() {
    const { workspace } = this.app;

    try {
      let leaf: WorkspaceLeaf | null = null;
      const leaves = workspace.getLeavesOfType(RSS_DASHBOARD_VIEW_TYPE);

      if (leaves.length > 0) {
        leaf = leaves[0] ?? null;
      } else {
        switch (this.settings.viewLocation) {
          case "left-sidebar":
            leaf = workspace.getLeftLeaf(false);
            break;
          case "right-sidebar":
            leaf = workspace.getRightLeaf(false);
            break;
          default:
            leaf = workspace.getLeaf("tab");
            break;
        }
      }

      if (leaf) {
        await leaf.setViewState({
          type: RSS_DASHBOARD_VIEW_TYPE,
          active: true,
        });
        void workspace.revealLeaf(leaf);
      }
    } catch {
      new Notice("Error opening RSS Dashboard view");
    }
  }

  public async openQueue(): Promise<void> {
    await this.activateView();
    await this.articleLoad.untilLoaded();
    (await this.getActiveDashboardView())?.openQueue();
  }

  /** The dashboard owns the article menu, so a player asks it for one. */
  private async showPlayerItemMenu(
    ...args: Parameters<ShowPlayerItemMenu>
  ): Promise<void> {
    const dashboard = await this.getActiveDashboardView();
    if (dashboard) {
      dashboard.showPlayerItemMenu(...args);
      return;
    }
    const [event, item, , open] = args;
    showQueueItemMenu(
      event,
      this.playbackQueue,
      item,
      open,
      () => void this.openQueue(),
      this.podcastDownloadService,
    );
  }

  public async activateDiscoverView(): Promise<void> {
    await this.activateView();
    await this.articleLoad.untilLoaded();
    (await this.getActiveDashboardView())?.openDiscover();
  }

  private async onArticleSaved(item: FeedItem): Promise<void> {
    // Match updateArticleFromReader: a missing or stale feedUrl falls back to guid.
    const feed =
      this.settings.feeds.find((f) => f.url === item.feedUrl) ||
      this.settings.feeds.find((f) =>
        f.items.some((candidate) => candidate.guid === item.guid),
      );
    const originalItem = feed?.items.find((i) => i.guid === item.guid);
    if (!feed || !originalItem) return;

    Object.assign(
      originalItem,
      applyAutomaticArticleTags(
        originalItem,
        { saved: true, savedFilePath: item.savedFilePath },
        this.settings,
      ),
    );

    // Saved-note association is article state: journal it, queue the checkpoint,
    // and wait for this one flush so the new path is on disk before the save
    // flow reports success.
    void this.settingsStore.queueArticleStateSave(
      savedAssociationJournalChanges(this.settings.feeds, [
        { feedUrl: feed.url, guid: originalItem.guid },
      ]),
    );
    await this.flushPendingWrites();

    // Resolve the association after persistence and each deferred leaf load.
    await this.syncSavedArticleAssociationUpdate(feed.url, item.guid);
  }

  /**
   * Applies a Reader mutation to open views, then persists it. Returns false
   * when the save rejected; the change is then rolled back in every open view
   * so no view keeps showing a state that was never persisted.
   */
  private async updateArticleFromReader(
    item: FeedItem,
    updates: Partial<FeedItem>,
    shouldRerender?: boolean,
  ): Promise<boolean> {
    const resolvedFeed =
      this.settings.feeds.find((f) => f.url === item.feedUrl) ||
      this.settings.feeds.find((f) =>
        f.items.some((candidate) => candidate.guid === item.guid),
      );
    if (!resolvedFeed) return true;

    const resolvedFeedUrl = resolvedFeed.url;
    item.feedUrl = resolvedFeedUrl;

    const normalizedUpdates = applyAutomaticArticleTags(
      item,
      updates,
      this.settings,
    );
    const originalItem = resolvedFeed.items.find((i) => i.guid === item.guid);
    if (!originalItem) return true;

    const previousValues = snapshotArticleFields(
      originalItem,
      normalizedUpdates,
    );

    // Reflect updates in open dashboard/reader views immediately, then persist.
    Object.assign(originalItem, normalizedUpdates);
    const descriptors: ArticleStateChange[] = [
      {
        feedUrl: resolvedFeedUrl,
        guid: originalItem.guid,
        changes: normalizedUpdates,
      },
    ];
    const freshRssRecord = this.recordForFreshRss(descriptors);
    try {
      await this.syncDashboardArticleUpdate(
        item.guid,
        resolvedFeedUrl,
        normalizedUpdates,
        !!shouldRerender,
      );
      await this.syncReaderArticleUpdate(
        item.guid,
        resolvedFeedUrl,
        normalizedUpdates,
      );
      // On disk before the save, or a crash between them lets the next pull
      // undo the change.
      await freshRssRecord;
      if (isArticleStateOnlyUpdate(normalizedUpdates)) {
        // The Reader rolls its controls back when a write fails, so this path
        // keeps an awaited, article-state-scoped write instead of the
        // fire-and-forget queue the dashboard uses. It is still not a full
        // feed pass (#1385), and the change is journaled before the write
        // (#1387).
        await this.saveArticleStateNow(descriptors);
      } else {
        await this.settingsStore.recordArticleStateChanges(
          articleStateJournalChanges(this.settings.feeds, descriptors),
        );
        await this.saveSettings();
      }
    } catch (error) {
      console.error("Failed to save Reader article update", error);
      await (
        await freshRssRecord
      )?.();
      await this.rollbackReaderArticleUpdate(
        originalItem,
        resolvedFeedUrl,
        previousValues,
        !!shouldRerender,
      );
      // The journal already holds the failed intent. Journal the restored
      // fields too, so replay lands on the rolled-back state instead of
      // resurrecting a change the user was told was not saved (#1380).
      await this.settingsStore.recordArticleStateChanges(
        articleStateJournalChanges(this.settings.feeds, [
          {
            feedUrl: resolvedFeedUrl,
            guid: originalItem.guid,
            changes: previousValues,
          },
        ]),
      );
      return false;
    }

    await this.syncReaderArticleUpdate(
      item.guid,
      resolvedFeedUrl,
      normalizedUpdates,
    );
    return true;
  }

  private async rollbackReaderArticleUpdate(
    article: FeedItem,
    feedUrl: string,
    previousValues: Partial<FeedItem>,
    shouldRerender: boolean,
  ): Promise<void> {
    for (const key of Object.keys(previousValues) as (keyof FeedItem)[]) {
      if (previousValues[key] === undefined) {
        delete article[key];
      }
    }
    Object.assign(article, previousValues);
    try {
      await this.syncDashboardArticleUpdate(
        article.guid,
        feedUrl,
        previousValues,
        shouldRerender,
      );
      await this.syncReaderArticleUpdate(article.guid, feedUrl, previousValues);
    } catch (error) {
      console.error("Failed to roll back Reader article update", error);
    }
  }

  private async syncReaderArticleUpdate(
    articleGuid: string,
    feedUrl: string,
    updates: Partial<FeedItem>,
  ): Promise<void> {
    const leaves = this.app.workspace.getLeavesOfType(RSS_READER_VIEW_TYPE);
    for (const leaf of leaves) {
      if (requireApiVersion("1.7.2")) {
        await leaf.loadIfDeferred();
      }
      const view = leaf.view;
      if (view instanceof ReaderView) {
        view.applyExternalUpdate(articleGuid, updates, feedUrl);
      }
    }
  }

  private async syncDashboardArticleUpdate(
    articleGuid: string,
    feedUrl: string,
    updates: Partial<FeedItem>,
    shouldRerender: boolean,
  ): Promise<void> {
    const leaves = this.getLoadedDashboardLeaves();
    for (const leaf of leaves) {
      if (requireApiVersion("1.7.2")) {
        await leaf.loadIfDeferred();
      }
      const view = leaf.view;
      if (view instanceof RssDashboardView) {
        view.applyExternalArticleUpdate(
          articleGuid,
          feedUrl,
          updates,
          shouldRerender,
        );
      }
    }
  }

  refreshFeeds(
    selectedFeeds?: Feed[],
    intent?: FeedRefreshIntent,
  ): Promise<void> {
    return this.runRefreshAndAutoRead(selectedFeeds, intent);
  }

  private async runRefreshAndAutoRead(
    selectedFeeds?: Feed[],
    intent?: FeedRefreshIntent,
  ): Promise<void> {
    if (!this.settings.freshRss || this.isStorageWriteBlocked) {
      await this.feedRefreshRunner.refreshFeeds(selectedFeeds, intent);
    } else {
      const refreshFeeds = await this.getFreshRssNormalRefresh().prepare(
        selectedFeeds,
        intent,
      );
      if (refreshFeeds === undefined) {
        await this.feedRefreshRunner.refreshFeeds(selectedFeeds, intent);
      } else if (refreshFeeds.length > 0) {
        await this.feedRefreshRunner.refreshFeeds(refreshFeeds, intent);
      }
    }
    await this.enqueueAutoReadProcessing();
  }

  refreshFailedFeeds(): Promise<void> {
    return this.feedRefreshRunner.refreshFailedFeeds();
  }

  /**
   * Apply feed limits (maxItemsLimit and autoDeleteDuration) to all feeds
   * This is useful when users want to apply their current settings to existing feeds
   */
  applyFeedLimitsToAllFeeds(): Promise<void> {
    return this.feedSubscriptionService.applyFeedLimitsToAllFeeds();
  }

  async refreshSelectedFeed(feed: Feed): Promise<void> {
    if (!this.settings.freshRss || this.isStorageWriteBlocked) {
      await this.feedRefreshRunner.refreshSelectedFeed(feed);
    } else {
      const refreshFeeds = await this.getFreshRssNormalRefresh().prepare(
        [feed],
        "targeted",
      );
      if (refreshFeeds === undefined) {
        await this.feedRefreshRunner.refreshSelectedFeed(feed);
      } else if (refreshFeeds.length > 0) {
        await this.feedRefreshRunner.refreshSelectedFeed(refreshFeeds[0]!);
      }
    }
    await this.enqueueAutoReadProcessing();
  }

  /** Stored feeds that fetch from their own source, not through FreshRSS. */
  getDirectFeeds(): Promise<Feed[]> {
    return this.getFreshRssNormalRefresh().getDirectFeeds();
  }

  /** Pulls FreshRSS for a linked feed; false means the feed is a direct one. */
  async pullLinkedFeed(feed: Feed): Promise<boolean> {
    const pulled = await this.getFreshRssNormalRefresh().pullIfLinked(feed);
    if (pulled) await this.enqueueAutoReadProcessing();
    return pulled;
  }

  refreshFeedsInFolder(folderPath: string): Promise<void> {
    return this.feedRefreshRunner.refreshFeedsInFolder(folderPath);
  }

  async updateArticle(
    articleGuid: string,
    feedUrl: string,
    updates: Partial<FeedItem>,
    shouldRefreshView = true,
  ) {
    if (this.isStagedArrivalReadOnly) return;
    if (this.isReadOnlyStorage && "read" in updates) return;
    const feed = this.settings.feeds.find((f) => f.url === feedUrl);
    if (!feed) return;

    const article = feed.items.find((item) => item.guid === articleGuid);
    if (!article) return;

    Object.assign(article, updates);

    // Article state goes through the coalesced queue, so a dashboard click is
    // never held on a full settings pass. Feed-content fields (cover image,
    // restricted reason) still need the full save that writes shards (#1385).
    // The changed identity and fields are journaled at the mutation site, so a
    // checkpoint never has to scan the feed list to derive them (#1387).
    const descriptors: ArticleStateChange[] = [
      { feedUrl, guid: article.guid, changes: updates },
    ];
    if (isArticleStateOnlyUpdate(updates)) {
      void this.queueArticleStateSave(descriptors);
    } else {
      await this.recordForFreshRss(descriptors);
      await this.settingsStore.recordArticleStateChanges(
        articleStateJournalChanges(this.settings.feeds, descriptors),
      );
      await this.saveSettings();
    }

    if (shouldRefreshView) {
      const view = await this.getActiveDashboardView();
      if (view) {
        view.refresh();
      }
    }

    await this.syncReaderArticleUpdate(articleGuid, feedUrl, updates);
  }

  private registerSavedArticleDeleteListener(): void {
    if (typeof this.app.vault.on !== "function") return;

    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        this.whenArticlesLoaded(() => {
          void this.handleSavedArticlePathDeleted(file).catch(
            (error: unknown) => {
              console.error(
                "[RSS Dashboard] Failed to update deleted saved notes:",
                error,
              );
            },
          );
        });
      }),
    );
  }

  private followPodcastDownloadRename(oldPath: string, newPath: string): void {
    this.podcastDownloadRecords.followRename(oldPath, newPath);
    this.podcastDownloadRetention.followRename(oldPath, newPath);
    this.podcastDownloadService.followRename(oldPath, newPath);
  }

  private handleSavedArticleVaultRename(
    file: { path: string },
    oldPath: string,
    isFolder: boolean,
  ): void {
    void this.handleSavedArticlePathRenamed(file, oldPath, isFolder).catch(
      (error: unknown) => {
        console.error(
          "[RSS Dashboard] Failed to update renamed saved notes:",
          error,
        );
      },
    );
  }

  private async handleSavedArticlePathRenamed(
    file: { path: string },
    oldPath: string,
    isFolder: boolean,
  ): Promise<void> {
    const updates = this.savedArticleAssociationService.renameTrackedPath(
      this.settings.feeds,
      oldPath,
      file.path,
      isFolder,
    );
    if (updates.length === 0) return;

    for (const update of updates) {
      await this.syncSavedArticleAssociationUpdate(update.feedUrl, update.guid);
    }

    // The renamed note's saved association is article state (#1385).
    void this.settingsStore.queueArticleStateSave(
      savedAssociationJournalChanges(this.settings.feeds, updates),
    );
    await this.flushPendingWrites();
  }

  private async handleSavedArticlePathDeleted(file: {
    path: string;
  }): Promise<void> {
    const updates = this.savedArticleAssociationService.clearDeletedPath(
      this.settings.feeds,
      file.path,
      file instanceof TFolder,
    );
    if (updates.length === 0) return;

    for (const update of updates) {
      await this.syncSavedArticleAssociationUpdate(update.feedUrl, update.guid);
    }

    // Clearing a deleted note's association is article state (#1385).
    void this.settingsStore.queueArticleStateSave(
      savedAssociationJournalChanges(this.settings.feeds, updates),
    );
    await this.flushPendingWrites();
  }

  private async syncSavedArticleAssociationUpdate(
    feedUrl: string,
    articleGuid: string,
  ): Promise<void> {
    const getCurrentUpdates = (): Partial<FeedItem> | undefined => {
      const article = this.settings.feeds
        .find((feed) => feed.url === feedUrl)
        ?.items.find((item) => item.guid === articleGuid);
      if (!article) return undefined;

      return {
        saved: article.saved ?? false,
        savedFilePath: article.savedFilePath,
        tags: article.tags?.map((tag) => ({ ...tag })) ?? [],
      };
    };

    const dashboardLeaves = this.getLoadedDashboardLeaves();
    for (const leaf of dashboardLeaves) {
      if (requireApiVersion("1.7.2")) {
        await leaf.loadIfDeferred();
      }
      const view = leaf.view;
      const updates = getCurrentUpdates();
      if (view instanceof RssDashboardView && updates) {
        view.applyExternalArticleUpdate(articleGuid, feedUrl, updates);
      }
    }

    const readerLeaves =
      this.app.workspace.getLeavesOfType(RSS_READER_VIEW_TYPE);
    for (const leaf of readerLeaves) {
      if (requireApiVersion("1.7.2")) {
        await leaf.loadIfDeferred();
      }
      const view = leaf.view;
      const updates = getCurrentUpdates();
      if (view instanceof ReaderView && updates) {
        view.applyExternalUpdate(articleGuid, updates, feedUrl);
      }
    }
  }

  importOpml(): void {
    if (this.isStorageWriteBlocked) return;
    const handleImportOpmlFile = async (file: File) => {
      const fileName = file.name.toLowerCase() || "";
      if (fileName.endsWith(".opml") || fileName.endsWith(".xml")) {
        const content = await file.text();
        try {
          const { feeds: newFeedsMetadata, folders: newFolders } =
            OpmlManager.parseOpmlMetadata(content);
          const result = await this.ingestFeedsForBackgroundImport(
            newFeedsMetadata,
            {
              mode: "update",
              folders: newFolders,
              globalOperation: true,
            },
          );

          if (result.refused) {
            return;
          }
          if (result.addedCount === 0) {
            new Notice("No new feeds found in the file.");
            return;
          }

          new Notice(
            `Imported ${result.addedCount} feeds. Articles will be fetched in the background.`,
          );
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          new Notice(message);
        }
      } else {
        new Notice("Please select a valid OPML or XML file.");
      }
    };

    const input = activeDocument.body.createEl("input", {
      attr: { type: "file", accept: ".opml,.xml,.backup" },
    });
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) {
        void handleImportOpmlFile(file);
      }
      input.remove();
    };
    input.click();
  }

  public startBackgroundImport(feeds: Feed[]): void {
    // ✅ BackgroundImportService extracted — all 882 currently green tests passing
    this.backgroundImportService.startBackgroundImport(feeds);
  }

  /**
   * Re-import one feed whose background import failed (#1309): a thin facade
   * over BackgroundImportService, which owns the re-import and its Notices.
   * The sidebar's "Retry import" action calls this; it is not a refresh.
   */
  public retryFeedImport(feed: Feed): void {
    if (this.isStorageWriteBlocked) return;
    if (this.feedOperationTracker.isPaused) {
      new Notice(IMPORT_RUNNING_NOTICE);
      return;
    }
    this.backgroundImportService.retryFeedImport(feed);
  }

  public async ingestFeedsForBackgroundImport(
    candidates: FeedIngestionCandidate[],
    options?: FeedIngestionOptions,
  ): Promise<FeedIngestionResult> {
    if (this.feedOperationTracker.isPaused) {
      new Notice(IMPORT_RUNNING_NOTICE);
      return { addedCount: 0, skippedCount: 0, queuedFeeds: [], refused: true };
    }
    return this.backgroundImportService.ingestFeedsForBackgroundImport(
      candidates,
      options,
    );
  }

  public importUserSettingsJson(): void {
    const input = activeDocument.body.createEl("input", {
      attr: {
        type: "file",
        accept: ".json,.backup,application/json",
      },
    });

    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      void this.importUserSettingsJsonFromFile(file).catch((error) => {
        new Notice(
          importFailureNotice(
            error,
            "Invalid rss-dashboard-user-preferences.json file",
          ),
        );
      });
    };

    input.click();
  }

  public async importUserSettingsJsonFromFile(
    file: File,
  ): Promise<ImportResult> {
    if (this.isStorageWriteBlocked) return "canceled";
    const result =
      await this.importExportService.importUserPreferencesFromFile(file);
    if (result === "canceled" && !this.isStorageWriteBlocked) {
      this.showImportCanceledNotice();
    }
    return result;
  }

  public async importLegacyDataJsonFromFile(file: File): Promise<ImportResult> {
    const result =
      await this.importExportService.importLegacyDataJsonFromFile(file);
    if (result === "canceled") this.showImportCanceledNotice();
    return result;
  }

  // ✅ ImportExportService extracted — delegates to service
  public getUserSettingsJson(): string {
    return this.importExportService.getUserSettingsJson();
  }

  public getPortableDataBundle() {
    const settings = this.readOnlySettingsBaseline
      ? cloneJson(this.readOnlySettingsBaseline)
      : this.settings;
    return this.feedStorageRepository.buildPortableDataBundle(settings);
  }

  public getFeedBundle() {
    return this.feedStorageRepository.buildFeedBundle(this.settings);
  }

  public getSettingsBundle() {
    return this.feedStorageRepository.buildSettingsBundle(this.settings);
  }

  /**
   * Ask the user to confirm a Replacing or Overwriting import (issue #377).
   * The dialog's backup action exports a full Portable data bundle, the only
   * format that also covers article state and storage configuration.
   */
  private async confirmImport(
    confirmation: ImportConfirmation,
  ): Promise<ImportDecision> {
    const modal = new ImportConfirmationModal(this.app, {
      confirmation,
      replacedList: await findListReplacedByMove(
        this.app,
        confirmation.storageLocationChange?.metadataStorage,
      ),
      exportBackup: () => this.exportPortableDataBundle(),
    });
    const decision = modal.waitForClose();
    modal.open();
    return decision;
  }

  private showImportCanceledNotice(): void {
    new Notice("Import canceled. Nothing was changed.");
  }

  /**
   * Show a Notice reflecting the outcome of an export attempt. Export
   * services return their result rather than notifying directly; this is the
   * caller-side translation into user-facing feedback.
   * @param {ExportBlobResult} result The result of the export operation
   * @param {string} filename Name of the exported file
   * @returns {void}
   */
  private showExportNotice(result: ExportBlobResult, filename: string): void {
    if (typeof result === "object") {
      new Notice(`Saved the export in your vault: ${result.savedPath}`, 10000);
      return;
    }
    if (result === "downloaded") {
      new Notice(`Downloading ${filename}`);
      return;
    }
    if (result === "shared") {
      new Notice(`Opened save menu for ${filename}`);
      return;
    }
    if (result === "canceled") {
      new Notice("Export canceled");
      return;
    }
    new Notice(`Unable to export ${filename}`);
  }

  /**
   * Show a Notice reflecting the outcome of a clipboard copy attempt. Export
   * services return their result rather than notifying directly; this is the
   * caller-side translation into user-facing feedback.
   * @param {"copied" | "failed"} result The result of the copy operation
   * @param {string} filename Name of the data that was copied
   * @returns {void}
   */
  private showCopyNotice(result: "copied" | "failed", filename: string): void {
    if (result === "copied") {
      new Notice(`Copied ${filename} to clipboard`);
      return;
    }
    new Notice(`Unable to copy ${filename}`);
  }

  public async exportUserSettingsJson(): Promise<void> {
    const result = await this.importExportService.exportUserSettingsJson();
    this.showExportNotice(result, "rss-dashboard-user-preferences.json");
  }

  public async exportDataJson(): Promise<void> {
    await this.flushPendingWrites();
    const unreadableFeedTitles = await this.unreadableDeprecatedFeedTitles();
    if (unreadableFeedTitles.length > 0) {
      new Notice(
        `This data.json export may be incomplete. Shard data could not be read for: ${unreadableFeedTitles.join(", ")}.`,
        10000,
      );
    }
    const result = await this.importExportService.exportDataJson();
    this.showExportNotice(result, "data.json");
  }

  private async unreadableDeprecatedFeedTitles(): Promise<string[]> {
    if (this.settings.storageMode !== "vault-shards") return [];
    const settings = this.readOnlySettingsBaseline
      ? cloneJson(this.readOnlySettingsBaseline)
      : cloneJson(this.settings);
    const readableShards =
      await this.feedStorageRepository.captureDeprecatedShardJson(settings);
    return settings.feeds
      .filter((feed) => feed.feedId && !readableShards.has(feed.feedId))
      .map((feed) => feed.title);
  }

  public async exportPortableDataBundle(): Promise<void> {
    await this.flushPendingWrites();
    const bundle = await this.getPortableDataBundleForExport();
    const filename = bundle.incomplete
      ? "rss-dashboard-portable-bundle-incomplete.json"
      : "rss-dashboard-portable-bundle.json";
    if (bundle.incomplete) {
      new Notice(
        `Portable export is incomplete. Source data could not be read for: ${bundle.incomplete.affectedFeedTitles.join(", ")}.`,
        10000,
      );
    }
    const result =
      await this.importExportService.exportPortableDataBundle(bundle);
    this.showExportNotice(result, filename);
  }

  public async getPortableDataBundleForExport() {
    const bundle = this.getPortableDataBundle();
    const unreadableFeedTitles = await this.unreadableDeprecatedFeedTitles();
    if (unreadableFeedTitles.length > 0) {
      bundle.incomplete = {
        reason: "unreadable-source-data",
        affectedFeedTitles: unreadableFeedTitles,
      };
    }
    return bundle;
  }

  public async importPortableDataBundleFromFile(
    file: File,
  ): Promise<ImportResult> {
    if (this.isStorageWriteBlocked) return "canceled";
    const result = await this.runStorageOperation(() =>
      this.importExportService.importPortableDataBundleFromFile(file),
    );
    if (result === "committed") {
      new Notice("Portable data bundle imported");
    } else {
      this.showImportCanceledNotice();
    }
    return result;
  }

  public async exportFeedBundle(): Promise<void> {
    await this.flushPendingWrites();
    const result = await this.importExportService.exportFeedBundle();
    this.showExportNotice(result, "rss-dashboard-feed-bundle.json");
  }

  public async importFeedBundleFromFile(file: File): Promise<ImportResult> {
    if (this.isStorageWriteBlocked) return "canceled";
    const result = await this.runStorageOperation(() =>
      this.importExportService.importFeedBundleFromFile(file),
    );
    if (result === "committed") {
      new Notice("Feed bundle imported");
    } else {
      this.showImportCanceledNotice();
    }
    return result;
  }

  public async exportSettingsBundle(): Promise<void> {
    const result = await this.importExportService.exportSettingsBundle();
    this.showExportNotice(result, "rss-dashboard-settings-bundle.json");
  }

  public async importSettingsBundleFromFile(file: File): Promise<ImportResult> {
    if (this.isStorageWriteBlocked) return "canceled";
    const result = await this.runStorageOperation(() =>
      this.importExportService.importSettingsBundleFromFile(file),
    );
    if (result === "committed") {
      new Notice("Settings bundle imported");
    } else {
      this.showImportCanceledNotice();
    }
    return result;
  }

  exportOpml(): void {
    void (async () => {
      const result = await this.importExportService.exportOpml();
      this.showExportNotice(result, "feeds.opml");
    })();
  }

  public async copyDataJsonToClipboard(): Promise<void> {
    await this.flushPendingWrites();
    const result = await this.importExportService.copyDataJsonToClipboard();
    this.showCopyNotice(result, "data.json");
  }

  public async copyUserSettingsJsonToClipboard(): Promise<void> {
    const result =
      await this.importExportService.copyUserSettingsJsonToClipboard();
    this.showCopyNotice(result, "rss-dashboard-user-preferences.json");
  }

  public async copyOpmlToClipboard(): Promise<void> {
    const result = await this.importExportService.copyOpmlToClipboard();
    this.showCopyNotice(result, "feeds.opml");
  }

  public async copyPortableDataBundleToClipboard(): Promise<void> {
    const result =
      await this.importExportService.copyPortableDataBundleToClipboard();
    this.showCopyNotice(result, "rss-dashboard-portable-bundle.json");
  }

  public async copyFeedBundleToClipboard(): Promise<void> {
    const result = await this.importExportService.copyFeedBundleToClipboard();
    this.showCopyNotice(result, "rss-dashboard-feed-bundle.json");
  }

  public async copySettingsBundleToClipboard(): Promise<void> {
    const result =
      await this.importExportService.copySettingsBundleToClipboard();
    this.showCopyNotice(result, "rss-dashboard-settings-bundle.json");
  }

  public getOrphanedUserStatePath(): Promise<string | null> {
    return this.feedStorageRepository.findOrphanedUserState(this.settings);
  }

  public getStorageStatus(): FeedStorageStatus {
    return this.feedStorageRepository.getStatus(this.settings);
  }

  /** Read-only comparison of shard files with the feed list (#318). */
  public checkStorageHealth(): Promise<StorageHealthResult> {
    return checkShardStorage({
      adapter: this.app.vault.adapter,
      getSettings: () => this.settings,
      getUnavailableReason: () => {
        if (this.settingsLoadFailed) return "Settings failed to load.";
        return this.isStagedArrivalReadOnly
          ? "Storage recovery is waiting for synced files."
          : null;
      },
    });
  }

  private async runStorageOperation<T>(run: () => Promise<T>): Promise<T> {
    this.storageOperationDepth += 1;
    try {
      return await run();
    } finally {
      this.storageOperationDepth -= 1;
    }
  }

  /** Holds off feed updates, cleanup, loads and saves while `run` imports. */
  private runExclusiveImport<T>(run: () => Promise<T>): Promise<T> {
    return this.runStorageOperation(async () => {
      const { idle, resume } = this.feedOperationTracker.pause();
      try {
        // First, because a stopped refresh still saves.
        await idle;
        return await this.settingsStore.holdStorageForImport(run);
      } finally {
        resume();
      }
    });
  }

  /**
   * Fetches a feed and applies the result, unless unload or an import stops it
   * first. Returns whether the result was applied.
   */
  public runFeedFetch<T>(
    fetch: (signal: AbortSignal) => Promise<T>,
    apply: (result: T) => Promise<void>,
  ): Promise<boolean> {
    return this.feedOperationTracker.runFetch(fetch, apply);
  }

  /** Why shard cleanup must not run now, or null. */
  public getStorageCleanupBlockReason(): string | null {
    if (this.settingsLoadFailed) return "Settings failed to load.";
    if (this.isStorageWriteBlocked) {
      return "Storage is read-only or waiting for synced files.";
    }
    if (this.storageOperationDepth > 0) {
      return "An import, migration or repair is running.";
    }
    if (this.feedOperationTracker.isRunning) return "A refresh is running.";
    return null;
  }

  private storageCleanupSource(): CleanupSource {
    return {
      adapter: this.app.vault.adapter,
      checkHealth: () => this.checkStorageHealth(),
      getSettings: () => this.settings,
      getBlockReason: () => this.getStorageCleanupBlockReason(),
    };
  }

  /** Moves possible orphan shards and old-folder leftovers to the trash (#319). */
  public readonly storageCleanup = {
    getBlockReason: () => this.getStorageCleanupBlockReason(),
    planOrphans: () => planOrphanCleanup(this.storageCleanupSource()),
    runOrphans: (plan: Parameters<typeof runOrphanCleanup>[1]) =>
      runOrphanCleanup(this.storageCleanupSource(), plan),
    planLegacy: () => planLegacyCleanup(this.storageCleanupSource()),
    runLegacy: (plan: Parameters<typeof runLegacyCleanup>[1]) =>
      runLegacyCleanup(this.storageCleanupSource(), plan),
  };

  /** Vault-relative path of the data.json that metadata is actually written to. */
  public getMetadataFilePath(): string {
    const metadataFolder =
      getMetadataPath(this.settings) ?? this.manifest.dir ?? "";
    const trimmed = metadataFolder.replace(/[\\/]+$/g, "");
    return trimmed ? `${trimmed}/data.json` : "data.json";
  }

  public getFeedLocalStorageAddress(feed: Feed): FeedLocalStorageAddress {
    const resolved = this.feedStorageRepository.getFeedLocalStorageAddress(
      this.settings,
      feed,
    );

    if (resolved.mode !== "legacy-json") {
      return resolved;
    }

    const relativeDataPath = this.getMetadataFilePath();

    return {
      ...resolved,
      address:
        this.resolveVaultRelativePathToOsPath(relativeDataPath) ??
        relativeDataPath,
    };
  }

  public getFeedShardHealth(feed: Feed): FeedShardHealth | null {
    return this.feedStorageRepository.getFeedShardHealth(feed);
  }

  public getLargeShardBytes(feed: Feed): number | null {
    return this.feedStorageRepository.getLargeShardBytes(feed);
  }

  public clearFeedShardHealth(feed: Feed): void {
    this.feedStorageRepository.clearFeedShardHealth(feed);
  }

  private resolveVaultRelativePathToOsPath(
    vaultRelativePath: string,
  ): string | null {
    const targetPath = vaultRelativePath.trim();
    if (!targetPath) {
      return null;
    }

    const adapter = this.app.vault.adapter as VaultAdapterPathAccess;

    if (typeof adapter.getFullPath === "function") {
      const resolved = adapter.getFullPath(targetPath);
      if (typeof resolved === "string" && resolved.trim().length > 0) {
        return resolved;
      }
    }

    const requireFn = getRequireFunction();
    const pathModule = requireFn?.("path");
    const basePath =
      typeof adapter.getBasePath === "function" ? adapter.getBasePath() : "";

    if (
      !basePath ||
      typeof basePath !== "string" ||
      !isPathModuleLike(pathModule)
    ) {
      return null;
    }

    return pathModule.join(basePath, targetPath);
  }

  /** Resolves to the new folder, or null when nothing was migrated. */
  public migrateToVaultShardsV2(folder?: string): Promise<string | null> {
    return this.runStorageOperation(() =>
      this.runMigrateToVaultShardsV2(folder),
    );
  }

  private async runMigrateToVaultShardsV2(
    folder?: string,
  ): Promise<string | null> {
    if (this.settingsLoadFailed) return null;
    await this.flushPendingWrites();
    storageLog("Plugin migration v2 requested", {
      currentMode: this.settings.storageMode,
      folder: this.settings.storageFolder,
      feedCount: this.settings.feeds.length,
    });

    const snapshot = await this.captureDeprecatedVaultSnapshot();
    if (!snapshot) return null;
    const source = this.migrationSource(snapshot.mode, snapshot.settings);
    const chosenFolder = folder ?? defaultMigrationFolder(source);
    const problem = migrationFolderProblem(chosenFolder, source);
    if (problem) throw new Error(problem);
    const destination = toMigrationDestination(
      await matchExistingFolderCase(chosenFolder, this.app.vault.adapter),
    );

    try {
      const migrated = await migrateDeprecatedVaultToV2(
        snapshot,
        destination,
        this.v2MigrationWriter(),
        this.startupRecordWriter(),
      );
      Object.assign(this.settings, migrated);
      this.initializeSettingsBackedServices();
      await this.refreshDashboardViews();
      if (this.settingTab) {
        this.settingTab.refresh();
      }
      storageLog("Plugin migration v2 completed", {
        currentMode: this.settings.storageMode,
        folder: this.settings.storageFolder,
      });
      return destination.metadataFolder;
    } catch (error) {
      storageError("Plugin migration v2 failed", error, {
        currentMode: this.settings.storageMode,
        folder: this.settings.storageFolder,
      });
      if (error instanceof MigrationDestinationConflictError) {
        new Notice(error.message, 10000);
      }
      throw error;
    }
  }

  /** Null when the vault is not on a deprecated storage mode. */
  public getMigrationSource(): MigrationSource | null {
    const settings = this.readOnlySettingsBaseline ?? this.settings;
    const mode = this.settings.storageMode;
    if (!isDeprecatedStorageMode(mode)) return null;
    return this.migrationSource(mode as DeprecatedStorageMode, settings);
  }

  private migrationSource(
    mode: DeprecatedStorageMode,
    settings: RssDashboardSettings,
  ): MigrationSource {
    return {
      mode,
      storageFolder: resolveFeedStorageFolder(settings.storageFolder),
      metadataFolder: resolveMetadataFolder(settings.metadataStorageFolder),
      configDir: this.app.vault.configDir,
    };
  }

  /** Resolves to the new folder, or null when nothing was migrated. */
  public async backupAndMigrateStorageToV2(
    folder?: string,
  ): Promise<string | null> {
    if (this.settingsLoadFailed) return null;
    storageLog("Running backup before migrating to vault-shards-v2");
    try {
      await this.autoBackupCoordinator.backupBeforeMigration();
    } catch (e) {
      storageError("Backup failed before migration", e);
      new Notice("Backup failed, proceeding with migration...");
    }
    return this.migrateToVaultShardsV2(folder);
  }

  /**
   * Captures the deprecated source vault, frozen before any destination write.
   * Returns null when the vault is no longer on a deprecated mode (for example
   * a reload moved it to v2 while the user confirmed the migration).
   */
  private async captureDeprecatedVaultSnapshot(): Promise<DeprecatedVaultSnapshot | null> {
    const mode = this.settings.storageMode;
    if (!isDeprecatedStorageMode(mode)) return null;
    const settings = this.readOnlySettingsBaseline
      ? cloneJson(this.readOnlySettingsBaseline)
      : cloneJson(this.settings);
    const shardJsonByFeedId =
      mode === "vault-shards"
        ? await this.feedStorageRepository.captureDeprecatedShardJson(settings)
        : new Map<string, string>();
    const pluginDataPath = this.pluginDataPath();
    const pluginDataJson = (await this.app.vault.adapter.exists(pluginDataPath))
      ? await this.app.vault.adapter.read(pluginDataPath)
      : null;
    return {
      mode: mode as DeprecatedStorageMode,
      settings,
      pluginDataJson,
      shardJsonByFeedId,
    };
  }

  private pluginDataPath(): string {
    const configuredDir = this.manifest.dir
      ? normalizePath(this.manifest.dir)
      : normalizePath(
          `${this.app.vault.configDir}/plugins/${this.manifest.id}`,
        );
    const dir =
      configuredDir === "." || configuredDir === "/" ? "" : configuredDir;
    return normalizePath(dir ? `${dir}/data.json` : "data.json");
  }

  private v2MigrationWriter(): V2MigrationWriter {
    return {
      write: (destinationSettings, migrationFingerprint) =>
        this.feedStorageRepository.stageV2Destination(
          destinationSettings,
          migrationFingerprint,
        ),
      verify: (destinationSettings, migrationFingerprint) =>
        this.feedStorageRepository.verifyV2Destination(
          destinationSettings,
          migrationFingerprint,
        ),
      complete: (destinationSettings, migrationFingerprint) =>
        this.feedStorageRepository.completeV2MigrationDestination(
          destinationSettings,
          migrationFingerprint,
        ),
    };
  }

  private startupRecordWriter(): StartupRecordWriter {
    const dataPath = this.pluginDataPath();
    const backupPath = `${dataPath}.rss-dashboard-before-v2`;
    return {
      preserveBackup: async (content) => {
        // An older backup is never overwritten: the current copy takes the next
        // free name, so a retry is not blocked (ADR 0053).
        const { adapter } = this.app.vault;
        let path = backupPath;
        for (let copy = 2; await adapter.exists(path); copy += 1) {
          if ((await adapter.read(path)) === content) return;
          path = `${backupPath}-${copy}`;
        }
        await adapter.write(path, content);
      },
      write: (content) => this.saveData(JSON.parse(content)),
    };
  }

  public getUnloadedShardFeedCount(): number {
    return this.feedStorageRepository.countUnloadedFeeds(this.settings);
  }

  public previewRepairVaultStorage(): Promise<RepairPreview> {
    return this.feedStorageRepository.previewRepairVaultShards(this.settings);
  }

  public async repairVaultShards(): Promise<RepairResult> {
    if (this.settingsLoadFailed || this.isStorageWriteBlocked) {
      return { skippedFeedCount: this.settings.feeds.length };
    }
    await this.flushPendingWrites();
    storageLog("Plugin repair requested", {
      currentMode: this.settings.storageMode,
      folder: this.settings.storageFolder,
      feedCount: this.settings.feeds.length,
    });
    try {
      const result = await this.feedStorageRepository.repairVaultShards(
        this.settings,
        this.getMetadataSaveCallback(),
      );
      if (this.settingTab) {
        this.settingTab.refresh();
      }
      storageLog("Plugin repair completed");
      return result;
    } catch (error) {
      storageError("Plugin repair failed", error, {
        currentMode: this.settings.storageMode,
        folder: this.settings.storageFolder,
      });
      throw error;
    }
  }

  /** Alias required by StorageSettingsPlugin interface. Delegates to repairVaultShards(). */
  public async repairVaultStorage(): Promise<RepairResult> {
    return this.runStorageOperation(() => this.repairVaultShards());
  }

  // ✅ ImportExportService extracted — all 875 tests passing

  // ✅ FolderService extracted — delegates to service
  public async openStorageFolderInSystem(folderPath?: string): Promise<void> {
    const targetFolder = (folderPath ?? this.settings.storageFolder).trim();
    if (!targetFolder) {
      throw new Error("Storage folder path is empty.");
    }

    try {
      const requireFn = getRequireFunction();
      const shell =
        getShellFromModule(requireFn?.("@electron/remote")) ??
        getShellFromModule(requireFn?.("electron"));
      const pathModule = requireFn?.("path");
      const adapter = this.app.vault.adapter as VaultAdapterPathAccess;
      const basePath =
        typeof adapter.getBasePath === "function"
          ? adapter.getBasePath()
          : typeof adapter.getFullPath === "function"
            ? adapter.getFullPath(".")
            : "";

      if (!shell || !isPathModuleLike(pathModule) || !basePath) {
        throw new Error("Open folder is only available on desktop vaults.");
      }

      const fullPath = pathModule.join(basePath, targetFolder);
      const openResult = await shell.openPath(fullPath);
      if (typeof openResult === "string" && openResult.trim().length > 0) {
        throw new Error(openResult);
      }
    } catch (error) {
      throw error instanceof Error
        ? error
        : new Error("Failed to open shard folder.");
    }
  }

  private async repairMissingFolderPathsForFeeds(
    isDeletedFolder?: (path: string) => boolean,
  ): Promise<void> {
    if (!this.folderService) return; // guard: service not yet initialized during first loadSettings()
    // ✅ FolderService extracted — delegates to service
    await this.folderService.repairMissingFolderPathsForFeeds({
      onSaveSettings: () => this.saveSettings(),
      isDeletedFolder,
    });
  }

  /**
   * Ensures a folder path exists in the settings hierarchy
   * Handles nested paths like "News/Tech"
   */
  async ensureFolderExists(
    folderPath: string,
    options?: { saveSettings?: boolean; refreshView?: boolean },
  ): Promise<boolean> {
    // ✅ FolderService extracted — delegates to service
    return this.folderService.ensureFolderExists(folderPath, {
      saveSettings: options?.saveSettings,
      refreshView: options?.refreshView,
      onSaveSettings: () => this.saveSettings(),
      onRefreshView: async () => {
        const view = await this.getActiveDashboardView();
        if (view) {
          void view.refresh();
        }
      },
    });
  }

  // ✅ FolderService extracted — all 865 tests passing

  async addFeed(
    title: string,
    url: string,
    folder: string,
    autoDeleteDuration?: number,
    maxItemsLimit?: number,
    scanInterval?: number,
    feedKeywordRules?: FeedKeywordRulesSettings,
    customTemplate?: string,
    excludeFromRefresh?: boolean,
    customTags?: string[],
    options?: {
      showNotice?: boolean;
      feedEncoding?: FeedEncoding;
      articleContentFirst?: ArticleContentFirst;
      globalOperation?: boolean;
    },
  ): Promise<boolean> {
    const added = await this.feedSubscriptionService.addFeed(
      title,
      url,
      folder,
      autoDeleteDuration,
      maxItemsLimit,
      scanInterval,
      feedKeywordRules,
      customTemplate,
      excludeFromRefresh,
      customTags,
      options,
    );
    if (added) await this.enqueueAutoReadProcessing();
    return added;
  }

  addSubfolder(parentFolderName: string, subfolderName: string): Promise<void> {
    return this.feedSubscriptionService.addSubfolder(
      parentFolderName,
      subfolderName,
    );
  }

  editFeed(
    feed: Feed,
    newTitle: string,
    newUrl: string,
    newFolder: string,
  ): Promise<void> {
    return this.feedSubscriptionService.editFeed(
      feed,
      newTitle,
      newUrl,
      newFolder,
    );
  }

  async loadSettings(onSettingsRead?: () => void): Promise<void> {
    await this.settingsStore.loadSettings(onSettingsRead);
    if (this.articleLoad.isAbandoned) return;
    this.readOnlySettingsBaseline = this.isReadOnlyStorage
      ? cloneJson(this.settings)
      : null;
    await this.enqueueAutoReadProcessing();
  }

  public get isPluginFolderDataMissing(): boolean {
    return this.settingsStore.isPluginFolderDataMissing;
  }

  public get settingsLoadIssue(): SettingsLoadIssue | null {
    return this.settingsStore.settingsLoadIssue;
  }

  public get isStagedArrivalReadOnly(): boolean {
    return this.settingsStore.isStagedArrivalReadOnly;
  }

  public get stagedArrivalRecoveryIssues(): string[] {
    return this.settingsStore.stagedArrivalRecoveryIssues;
  }

  public get isStorageWriteBlocked(): boolean {
    return this.isReadOnlyStorage || this.isStagedArrivalReadOnly;
  }

  public async retryStagedStorageRecovery(): Promise<void> {
    await this.settingsStore.reloadAfterDelivery();
    await this.refreshDashboardViews();
    this.settingTab?.refresh();
  }

  /** The choices for a missing or damaged `user-state.json`, or null (#2268). */
  public get userStateRecovery(): UserStateRecovery | null {
    return this.isStagedArrivalReadOnly
      ? this.feedStorageRepository.getUserStateRecovery()
      : null;
  }

  public async restoreUserState(source: UserStateRestoreSource): Promise<void> {
    let didRestore = false;
    try {
      didRestore = await this.settingsStore.restoreUserState(source);
    } catch (error) {
      storageError("Failed to restore user-state.json", error);
    }
    if (!didRestore) {
      new Notice("RSS Dashboard: your marks could not be restored. Try again.");
    }
    await this.refreshDashboardViews();
    this.settingTab?.refresh();
  }

  public async startWithEmptyUserState(): Promise<void> {
    const confirm = new ConfirmActionModal(this.app, {
      title: "Start with empty marks?",
      message:
        "Read, starred, saved and tag marks that this device cannot recover are cleared, and syncing can clear them on your other devices too. Changes that this device recorded in about the last 30 days are kept. If user-state.json may still be syncing, cancel and wait for it.",
      confirmLabel: "Start with empty marks",
    });
    const confirmed = confirm.waitForClose();
    confirm.open();
    if (await confirmed) await this.restoreUserState("empty");
  }

  onExternalSettingsChange(): Promise<void> {
    return this.settingsStore.handleExternalSettingsChange();
  }

  private migrateLegacySettings(): boolean {
    return migrateSettings(this.settings);
  }

  /**
   * Finds the stored item a player reports progress for. The matching policy
   * lives in `resolvePlaybackTarget`; the composition root only supplies the
   * current feed list (#1380).
   */
  public updatePlaybackProgress(
    feedUrl: string,
    itemGuid: string,
    position: number,
    duration: number,
    flush = false,
    sourceItem?: FeedItem,
  ): void {
    if (!this.settings.media.rememberPlaybackProgress) {
      return;
    }

    const target = resolvePlaybackTarget(
      this.settings.feeds,
      feedUrl,
      itemGuid,
      sourceItem,
    );
    if (!target) return;

    const { feed: feedForItem, item } = target;
    if (!(duration > 0) || position < 0) return;

    item.playbackProgress = { position, duration, lastUpdated: Date.now() };
    // A dashboard card holds a copy of the stored item and hands that copy to
    // the Reader. With the Reader in a split or sidebar the dashboard is not
    // re-rendered, so a reopen reads the copy: it must carry the new position
    // too, or the video resumes where it was first opened (#1236).
    if (sourceItem && sourceItem !== item) {
      sourceItem.playbackProgress = { ...item.playbackProgress };
    }

    const changes = articleStateChanges(feedForItem.feedId, item.guid, {
      playbackProgress: { ...item.playbackProgress },
    });
    const journalChange = changes[0];
    if (journalChange) {
      // Progress events are coalesced by article before the journal append, so
      // continuous playback does not add one write per event (#1380).
      this.settingsStore.recordPlaybackProgressChange(journalChange);
    }

    if (flush) {
      void this.queueArticleStateSave();
      void this.flushPendingWrites();
      return;
    }

    // One coalesced article-state queue owns playback progress persistence, so
    // a burst of progress events shares one write after the interaction.
    void this.queueArticleStateSave();
  }

  public async clearPlaybackProgress(): Promise<number> {
    if (this.isStorageWriteBlocked) return 0;
    let clearedCount = 0;
    for (const feed of this.settings.feeds) {
      for (const item of feed.items) {
        if (!item.playbackProgress) {
          continue;
        }

        delete item.playbackProgress;
        clearedCount++;
      }
    }

    const appWithLocalStorage = this.app as unknown as {
      removeLocalStorage?: (key: string) => void;
      saveLocalStorage?: (key: string, value: unknown) => void;
    };
    if (typeof appWithLocalStorage.removeLocalStorage === "function") {
      appWithLocalStorage.removeLocalStorage("rss-podcast-progress");
    } else if (typeof appWithLocalStorage.saveLocalStorage === "function") {
      appWithLocalStorage.saveLocalStorage("rss-podcast-progress", null);
    }

    if (clearedCount > 0) {
      void this.queueArticleStateSave();
      await this.flushPendingWrites();
    }

    return clearedCount;
  }

  private async migrateMediaProgressOnStartup(): Promise<void> {
    if (this.isStorageWriteBlocked) return;
    if (!this.settings.media.rememberPlaybackProgress) {
      return;
    }

    const appWithLocalStorage = this.app as unknown as LegacyLocalStorageApi;
    if (typeof appWithLocalStorage.loadLocalStorage !== "function") return;

    const legacyProgress = appWithLocalStorage.loadLocalStorage(
      "rss-podcast-progress",
    );
    const migrationProgress = isRecord(legacyProgress) ? legacyProgress : {};
    let migratedCount = 0;
    for (const guid in migrationProgress) {
      const data = migrationProgress[guid];
      if (!isLegacyPlaybackProgressEntry(data)) continue;

      for (const feed of this.settings.feeds) {
        const item = feed.items.find((i) => i.guid === guid);
        if (!item || item.playbackProgress) continue;

        item.playbackProgress = {
          position: data.position,
          duration: data.duration,
          lastUpdated: Date.now(),
        };
        migratedCount++;
        break;
      }
    }
    if (migratedCount > 0) {
      storageLog(
        `[RSS Dashboard] Migrated ${migratedCount} media progress items.`,
      );
      await this.saveSettings();
    }

    if (typeof appWithLocalStorage.removeLocalStorage === "function") {
      appWithLocalStorage.removeLocalStorage("rss-podcast-progress");
    } else {
      appWithLocalStorage.saveLocalStorage?.("rss-podcast-progress", null);
    }
  }

  public undoArticleDelete(): void {
    undoLastDelete(this);
  }

  public getDeletionViews(): RssDashboardView[] {
    return this.app.workspace
      .getLeavesOfType(RSS_DASHBOARD_VIEW_TYPE)
      .map(({ view }) => view)
      .filter((view) => view instanceof RssDashboardView);
  }

  public getMetadataSaveCallback(): (data: unknown) => Promise<void> {
    return this.settingsStore.getMetadataSaveCallback();
  }

  async saveSettings(options: PersistSettingsOptions = {}): Promise<void> {
    const { playbackQueue } = this.settings;
    await this.settingsStore.saveSettings(options);
    // A save takes the articles of a deleted feed out of the queue (#2398).
    if (this.settings.playbackQueue !== playbackQueue) {
      this.playbackQueue.notify();
    }
  }

  private getFreshRssSetup(): FreshRssConnectionSetup {
    this.freshRssSetup ??= new FreshRssConnectionSetup(
      this.app,
      () => this.settings,
      () => this.saveSettings(),
      (feedId, expectedFeedUrl) =>
        this.feedStorageRepository.readVerifiedOrphanFeedItems(
          this.settings,
          feedId,
          expectedFeedUrl,
        ),
      this.getFreshRssTwoWay(),
      (arrived) => this.playbackQueue.autoAdd(arrived),
    );
    return this.freshRssSetup;
  }

  private getFreshRssTwoWay(): FreshRssTwoWaySync {
    this.freshRssTwoWay ??= createFreshRssTwoWaySync(this.app, this.manifest, {
      getSettings: () => this.settings,
      saveSettings: () => this.saveSettings(),
      recordArticleStates: (changes) =>
        this.settingsStore.recordArticleStateChanges(changes),
    });
    return this.freshRssTwoWay;
  }

  /**
   * Keeps what the user just changed for the next FreshRSS refresh (#2264).
   * Resolves to an undo for a change whose save fails.
   */
  private async recordForFreshRss(
    changes: readonly ArticleStateChange[],
  ): Promise<(() => Promise<void>) | undefined> {
    if (!this.settings.freshRssTwoWay || this.isStorageWriteBlocked) return;
    return this.getFreshRssTwoWay().recordUserChanges(changes);
  }

  private getFreshRssNormalRefresh(): FreshRssNormalRefresh {
    return new FreshRssNormalRefresh({
      getSettings: () => this.settings,
      isReadOnlyStorage: () => this.isStorageWriteBlocked,
      getLinkedFeedIds: () => this.getFreshRssSetup().getLinkedFeedIds(),
      syncNow: () => this.syncFreshRssNow(),
      refreshViews: () => this.refreshDashboardViews(),
      showNotice: (message) => new Notice(message),
      announce: (message) =>
        this.app.workspace.trigger(REFRESH_ANNOUNCEMENT_EVENT, message),
    });
  }

  public async saveFreshRssConfiguration(
    endpoint: string,
    credentialReference: string,
  ): Promise<void> {
    await this.getFreshRssSetup().saveConfiguration(
      endpoint,
      credentialReference,
    );
  }

  /** Explicit opt-in; no lifecycle or refresh path invokes this method. */
  public async testFreshRssConnection(): Promise<FreshRssConnectionStatus> {
    return this.getFreshRssSetup().testConnection();
  }

  /** Core entry point for FreshRSS sync; the dashboard's normal refresh calls it. */
  public syncFreshRssNow(): Promise<FreshRssSyncOutcome> {
    return this.runFreshRssOperation((owner) =>
      this.getFreshRssSetup().syncNow(owner),
    );
  }

  /** Counts what two-way sync would change; sends and changes nothing. */
  public compareFreshRssTwoWay(): Promise<FreshRssTwoWayComparison> {
    return this.runFreshRssOperation((owner) =>
      this.getFreshRssSetup().compareForTwoWay(owner),
    );
  }

  public enableFreshRssTwoWay(
    comparison: Extract<FreshRssTwoWayComparison, { outcome: "compared" }>,
  ): Promise<void> {
    return this.getFreshRssTwoWay().enable(comparison.scope, comparison.plan);
  }

  public disableFreshRssTwoWay(): Promise<void> {
    return this.getFreshRssTwoWay().disable();
  }

  private async runFreshRssOperation<T>(
    run: (owner: FreshRssSyncOwner) => Promise<T>,
  ): Promise<T | { outcome: "not-started" } | { outcome: "cancelled" }> {
    const signal = this.feedOperationTracker.begin(1);
    if (!signal) return { outcome: "not-started" };

    const owner: FreshRssSyncOwner = {
      signal,
      beginCommit: () => this.feedOperationTracker.disableCancellation(),
      throwIfInactive: () => {
        if (signal.aborted) throw new Error("FreshRSS sync was stopped.");
      },
    };
    try {
      return await run(owner);
    } catch (error) {
      if (signal.aborted) return { outcome: "cancelled" };
      throw error;
    } finally {
      await this.feedOperationTracker.end(signal);
    }
  }

  /**
   * Whether the vault's feed storage is read-only at the 3.0 cutoff (ADR
   * 0024): Legacy JSON or Shard storage v1. Distinct from `settingsLoadFailed`.
   */
  public get isReadOnlyStorage(): boolean {
    return this.settingsStore.isReadOnlyStorage;
  }

  /** Opens the cutoff prompt from the persistent Dashboard, Reader, or Settings action. */
  public openStorageMigrationModal(): void {
    new StorageMigrationModal(this.app, this).open();
  }

  /**
   * Queues a UI-facing article-state change (read, starred, tags, saved,
   * playback) for one coalesced write. Views know a feed by URL; the facade
   * maps the descriptor to the journal's device-local identity. The change is
   * appended to the device-local journal before the interaction returns, so an
   * abrupt close keeps it. Callers update memory and the UI first and never
   * await persistence here (#1380).
   */
  public queueArticleStateSave(
    changes: readonly ArticleStateChange[] = [],
  ): Promise<void> {
    if (changes.length > 0) void this.recordForFreshRss(changes);
    return this.settingsStore.queueArticleStateSave(
      articleStateJournalChanges(this.settings.feeds, changes),
    );
  }

  /** Writes queued article-state changes now and resolves after they land. */
  public flushPendingWrites(): Promise<void> {
    return this.settingsStore.flushPendingWrites();
  }

  /**
   * Writes article state now for a caller that must know the write failed (the
   * Reader rolls its controls back). Dashboard changes use the coalesced queue
   * instead. The changed fields are journaled before the write. Goes through
   * `saveSettings` so the scope and the suppressed-write gate match the queue,
   * and shard v1 keeps its full save.
   */
  async saveArticleStateNow(
    changes: readonly ArticleStateChange[] = [],
  ): Promise<void> {
    await this.settingsStore.recordArticleStateChanges(
      articleStateJournalChanges(this.settings.feeds, changes),
    );
    await this.saveSettings(this.settingsStore.articleStatePersistOptions());
  }

  migrateMetadataToVaultLocation(): Promise<void> {
    return this.settingsStore.migrateMetadataToVaultLocation();
  }

  revertMetadataToPluginDefault(): Promise<void> {
    return this.settingsStore.revertMetadataToPluginDefault();
  }

  onunload() {
    // A load cut short changed nothing, so there is nothing to write either.
    const hasLoadedArticles = !this.articleLoad.isLoading;
    this.articleLoad.abandon();
    this.tagChipRadiusSync?.dispose();
    this.tagChipRadiusSync = null;
    this.versionStatusBar?.dispose();
    this.versionStatusBar = null;
    this.autoRefreshScheduler?.stop();
    const flushBackups = async (): Promise<void> => {
      const pendingWrites = [this.flushPendingWrites()];
      const time = this.playbackQueue.records?.time;
      if (time) pendingWrites.push(time.flush());
      if (!this.isStorageWriteBlocked) {
        pendingWrites.push(this.podcastDownloadService.flushPendingDeletions());
      }
      await Promise.all(pendingWrites);
      await this.autoBackupCoordinator.flushOnUnload();
    };

    this.settingsStore.dispose();
    this.fullBackupScheduler.dispose();

    this.previewImageCache.dispose();
    this.feedOperationTracker.dispose();

    this.cancelPendingStartupRefresh(true);

    if (!hasLoadedArticles) return;
    // Obsidian does not await onunload. Flush state, pending audio deletion and
    // the final backup on a best-effort basis.
    void flushBackups().catch((e: unknown) => {
      console.error("[RSS Dashboard] Unload cleanup failed:", e);
    });
  }

  public cancelPendingStartupRefresh(isUnloading = false): void {
    if (this.startupRefreshTimeoutId === null) return;
    window.clearTimeout(this.startupRefreshTimeoutId);
    this.startupRefreshTimeoutId = null;
    if (!isUnloading) {
      this.backgroundImportService?.resumePendingImports();
      this.autoRefreshScheduler?.start();
    }
  }
}
