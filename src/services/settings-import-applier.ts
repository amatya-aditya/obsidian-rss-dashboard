import { Notice } from "obsidian";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type Folder,
  type RssDashboardSettings,
  type Tag,
} from "../types/types";
import type { DeepPartial } from "../types/deep-partial";
import {
  keptStorageFields,
  type FeedStorageRepository,
  type PersistSettingsOptions,
} from "./feed-storage-repository";
import { StorageWriteBlockedError } from "./feed-storage-runner";
import { ImportSaveError, type ImportKind } from "./import-confirmation-model";
import { cloneJson } from "./storage-json";
import type { SettingsStore } from "./settings-store";
import { getDefaultItemLimit } from "../utils/mobile-settings";
import { mergeImportedSettingsGroups } from "../utils/settings-group-merge";

function storageLog(_message: string, _details?: unknown): void {}

function storageError(
  _message: string,
  _error: unknown,
  _details?: unknown,
): void {}

type ReplacingImport = DeepPartial<RssDashboardSettings> & {
  feeds?: Feed[];
  folders?: Folder[];
  availableTags?: Tag[];
};

export interface SettingsImportApplierOptions {
  /** Returns the live settings object; the applier never holds its own copy. */
  getSettings: () => RssDashboardSettings;
  /** The plugin owns the settings reference; a Replacing or Overwriting import reassigns it. */
  setSettings: (settings: RssDashboardSettings) => void;
  /** Tells whether settings loaded, and loads synced changes before an import. */
  store: Pick<
    SettingsStore,
    "settingsLoadFailed" | "loadUnseenChangesBeforeImport"
  >;
  /** Read on every call. */
  getFeedStorageRepository: () => FeedStorageRepository;
  getMetadataSaveCallback: () => (data: unknown) => Promise<void>;
  saveSettings: (options?: PersistSettingsOptions) => Promise<void>;
  migrateLegacySettings: () => boolean;
  initializeSettingsBackedServices: () => void;
  /** Runs an import with feed updates stopped. */
  runExclusiveImport: <T>(run: () => Promise<T>) => Promise<T>;
  refreshSettingTab: () => void;
  refreshDashboardViews: () => Promise<void>;
  renderDiscoverView: () => Promise<void>;
}

/**
 * Applies a confirmed import: replaces or overwrites the settings, runs the
 * legacy migration, rebuilds the settings-backed services, saves, and redraws
 * the setting tab and open views.
 */
export class SettingsImportApplier {
  constructor(private readonly options: SettingsImportApplierOptions) {}

  private get settings(): RssDashboardSettings {
    return this.options.getSettings();
  }

  private get feedStorageRepository(): FeedStorageRepository {
    return this.options.getFeedStorageRepository();
  }

  public async applyUserPreferencesImport(
    parsed: DeepPartial<RssDashboardSettings>,
    kind: ImportKind,
  ): Promise<void> {
    this.assertStorageWritable();
    if (kind === "replacing") {
      const parsedWithCollections = parsed as ReplacingImport;
      const replacesFeedList = Array.isArray(parsedWithCollections.feeds);
      // When the imported file replaces the feed list, feeds it lacks keep
      // their article state rather than counting as removed (issue #374).
      await this.saveOrRestore({ replacesFeedList }, () =>
        this.replaceSettings(parsedWithCollections, {}),
      );

      if (replacesFeedList) {
        new Notice("Imported JSON with feeds and settings");
      } else {
        const importedCollections: string[] = [];
        if (Array.isArray(parsedWithCollections.folders)) {
          importedCollections.push("folders");
        }
        if (Array.isArray(parsedWithCollections.availableTags)) {
          importedCollections.push("tags");
        }
        const collectionSummary = importedCollections.join(", ");
        new Notice(
          collectionSummary
            ? `Imported ${collectionSummary}${importedCollections.length === 2 ? "," : ""} and settings`
            : "Imported settings",
        );
      }
      return;
    }

    const {
      feeds: _feeds,
      folders: _folders,
      availableTags: _availableTags,
      ...settingsOnly
    } = parsed as ReplacingImport;
    void _feeds;
    void _folders;
    void _availableTags;

    await this.saveOrRestore({}, () => {
      this.options.setSettings(
        Object.assign(
          {},
          DEFAULT_SETTINGS,
          this.settings,
          mergeImportedSettingsGroups(this.settings, settingsOnly),
        ),
      );

      // Keep legacy keys and nested defaults normalized after import.
      this.options.migrateLegacySettings();
    });

    new Notice("Imported rss-dashboard-user-preferences.json");
  }

  /**
   * Applies a full legacy data.json, with feed updates stopped. It keeps the
   * vault's own storage mode and locations, and the file's article state wins
   * (issue #2127).
   */
  public async applyLegacyDataImport(
    data: DeepPartial<RssDashboardSettings>,
  ): Promise<void> {
    await this.options.runExclusiveImport(async () => {
      this.assertStorageWritable();
      await this.saveOrRestore(
        {
          replacesFeedList: true,
          authoritativeArticleState: true,
          restoresArticlePresence: true,
        },
        () =>
          this.replaceSettings(
            data as ReplacingImport,
            keptStorageFields(this.settings),
          ),
      );
    });
  }

  /** Refuses an import before it changes the live settings (ADR 0024). */
  private assertStorageWritable(): void {
    if (this.options.store.settingsLoadFailed) {
      throw ImportSaveError.nothingChanged();
    }
  }

  /**
   * Applies an import in memory, saves it and redraws the views. When the save
   * is refused or fails, puts the previous settings back, along with whatever
   * the failed save had already written, and throws an `ImportSaveError`.
   */
  private async saveOrRestore(
    persistOptions: PersistSettingsOptions,
    applyInMemory: () => void,
  ): Promise<void> {
    // Before the snapshot and the import, so that restoring keeps synced
    // changes and the save does not load them over the imported data.
    try {
      await this.options.store.loadUnseenChangesBeforeImport();
    } catch (error) {
      storageError("Could not load synced changes before the import", error);
      throw ImportSaveError.nothingChanged();
    }
    const previous = cloneJson(this.settings);
    // A save that drops such a feed deletes its shard, which cannot be rewritten.
    const hasUnloadedArticles =
      this.feedStorageRepository.countUnloadedFeeds(this.settings) > 0;
    let failure: ImportSaveError | null = null;
    try {
      applyInMemory();
      this.options.initializeSettingsBackedServices();
      await this.options.saveSettings({
        ...persistOptions,
        requireWrite: true,
        unseenChangesLoaded: true,
      });
      // A reload that failed meanwhile makes the save skip the write.
      this.assertStorageWritable();
    } catch (error) {
      storageError("Import save failed; restoring previous state", error);
      const restored = await this.restore(previous, error);
      const untouched = error instanceof StorageWriteBlockedError;
      failure =
        restored && (untouched || !hasUnloadedArticles)
          ? ImportSaveError.nothingChanged()
          : ImportSaveError.notRestored();
    }
    // The outcome is settled, so a view that cannot redraw must not hide it.
    try {
      await this.options.refreshDashboardViews();
      await this.options.renderDiscoverView();
    } catch (error) {
      console.error("[RSS Dashboard] Redraw after import failed:", error);
    }
    if (failure) throw failure;
  }

  /** Returns whether both memory and storage hold the previous data again. */
  private async restore(
    previous: RssDashboardSettings,
    error: unknown,
  ): Promise<boolean> {
    this.options.setSettings(previous);
    this.options.initializeSettingsBackedServices();
    if (error instanceof StorageWriteBlockedError) return true;
    try {
      await this.options.saveSettings({
        forceAllShards: true,
        forceMetadata: true,
        replacesFeedList: true,
        authoritativeArticleState: true,
        requireWrite: true,
        unseenChangesLoaded: true,
      });
      return !this.options.store.settingsLoadFailed;
    } catch (restoreError) {
      storageError("Restoring the previous state failed", restoreError);
      return false;
    }
  }

  /** Puts a Replacing import's settings, feeds, folders and tags in memory. */
  private replaceSettings(
    parsedWithCollections: ReplacingImport,
    storageFields: Partial<RssDashboardSettings>,
  ): void {
    const { folders, availableTags } = this.settings;
    this.options.setSettings({
      ...Object.assign(
        {},
        DEFAULT_SETTINGS,
        this.settings,
        mergeImportedSettingsGroups(this.settings, parsedWithCollections),
      ),
      ...storageFields,
    });
    // A file without a feed list keeps the current feeds, as it keeps
    // the current folders and tags (issue #386).
    const importedFeeds = parsedWithCollections.feeds;
    if (Array.isArray(importedFeeds)) {
      this.settings.feeds = importedFeeds;
    }
    this.settings.folders = Array.isArray(parsedWithCollections.folders)
      ? parsedWithCollections.folders
      : folders;
    this.settings.availableTags = Array.isArray(
      parsedWithCollections.availableTags,
    )
      ? parsedWithCollections.availableTags
      : availableTags;

    this.options.migrateLegacySettings();
    for (const feed of this.settings.feeds) {
      if (!feed.keywordRules) {
        feed.keywordRules = {
          overrideGlobalRules: false,
          includeLogic: "AND",
          rules: [],
        };
        continue;
      }
      feed.keywordRules = Object.assign(
        {},
        {
          overrideGlobalRules: false,
          includeLogic: "AND",
          rules: [],
        },
        feed.keywordRules,
      );

      // Migrate legacy feeds: apply default auto-delete and maxItems if not set
      // This ensures feeds imported before the fix will respect the global defaults
      if (typeof feed.autoDeleteDuration !== "number") {
        feed.autoDeleteDuration = this.settings.defaultAutoDeleteDuration;
      }
      if (typeof feed.maxItemsLimit !== "number") {
        feed.maxItemsLimit = getDefaultItemLimit(this.settings);
      }
    }
  }

  /**
   * Runs a bundle import that replaces the feeds, with feed updates stopped: one
   * that is running would put the previous articles back when it ends (#2284).
   */
  private async replaceFeedsFromBundle(
    importBundle: () => Promise<void>,
  ): Promise<void> {
    await this.options.runExclusiveImport(async () => {
      await importBundle();
      this.options.migrateLegacySettings();
      this.options.initializeSettingsBackedServices();
    });
  }

  public async applyPortableDataBundleImport(bundle: unknown): Promise<void> {
    if (this.options.store.settingsLoadFailed) return;
    storageLog("Plugin portable bundle import requested", {
      currentMode: this.settings.storageMode,
      folder: this.settings.storageFolder,
      feedCount: this.settings.feeds.length,
    });
    try {
      await this.replaceFeedsFromBundle(() =>
        this.feedStorageRepository.importPortableDataBundle(
          bundle,
          this.settings,
          this.options.getMetadataSaveCallback(),
        ),
      );
      this.options.refreshSettingTab();

      await this.options.refreshDashboardViews();
      await this.options.renderDiscoverView();
      storageLog("Plugin portable bundle import completed", {
        currentMode: this.settings.storageMode,
        folder: this.settings.storageFolder,
        feedCount: this.settings.feeds.length,
      });
    } catch (error) {
      storageError("Plugin portable bundle import failed", error, {
        currentMode: this.settings.storageMode,
        folder: this.settings.storageFolder,
      });
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  public async applyFeedBundleImport(bundle: unknown): Promise<void> {
    if (this.options.store.settingsLoadFailed) return;
    storageLog("Plugin Feed bundle import requested", {
      currentMode: this.settings.storageMode,
      folder: this.settings.storageFolder,
      feedCount: this.settings.feeds.length,
    });
    try {
      await this.replaceFeedsFromBundle(() =>
        this.feedStorageRepository.importFeedBundle(
          bundle,
          this.settings,
          this.options.getMetadataSaveCallback(),
        ),
      );
      this.options.refreshSettingTab();

      await this.options.refreshDashboardViews();
      await this.options.renderDiscoverView();
      storageLog("Plugin Feed bundle import completed", {
        feedCount: this.settings.feeds.length,
      });
    } catch (error) {
      storageError("Plugin Feed bundle import failed", error, {
        currentMode: this.settings.storageMode,
        folder: this.settings.storageFolder,
      });
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  public async applySettingsBundleImport(bundle: unknown): Promise<void> {
    if (this.options.store.settingsLoadFailed) return;
    storageLog("Plugin Settings bundle import requested", {
      currentMode: this.settings.storageMode,
      folder: this.settings.storageFolder,
    });
    try {
      await this.feedStorageRepository.importSettingsBundle(
        bundle,
        this.settings,
        this.options.getMetadataSaveCallback(),
      );
      this.options.migrateLegacySettings();
      this.options.initializeSettingsBackedServices();
      this.options.refreshSettingTab();

      await this.options.refreshDashboardViews();
      await this.options.renderDiscoverView();
      storageLog("Plugin Settings bundle import completed", {
        mode: this.settings.storageMode,
      });
    } catch (error) {
      storageError("Plugin Settings bundle import failed", error, {
        currentMode: this.settings.storageMode,
        folder: this.settings.storageFolder,
      });
      throw error instanceof Error ? error : new Error(String(error));
    }
  }
}
