/** Row renderers and actions for the native Storage settings page. */
import {
  DEFAULT_FEED_STORAGE_FOLDER,
  DEFAULT_METADATA_FOLDER,
  resolveFeedStorageFolder,
  resolveMetadataFolder,
} from "../../services/storage-defaults";
import {
  App,
  ButtonComponent,
  Notice,
  Setting,
  normalizePath,
  type WorkspaceLeaf,
} from "obsidian";
import type { ImportResult } from "../../services/import-export-service";
import { ImportSaveError } from "../../services/import-confirmation-model";
import { FolderSuggest } from "../../components/folder-suggest";
import { setCssProps } from "../../utils/platform-utils";
import { trashVaultFile, vaultFileExists } from "../../utils/vault-files";
import { DEFAULT_SETTINGS, type RssDashboardSettings } from "../../types/types";
import {
  MetadataCleanupModal,
  MetadataLocationClearModal,
  RepairPreviewModal,
  UnloadedFeedsFolderChangeModal,
  type MetadataCleanupAction,
} from "../modals/storage-settings-modals";
import {
  isHiddenFromSync,
  type FeedStorageStatus,
  type RepairPreview,
  type RepairResult,
} from "../../services/feed-storage-repository";
import { type StorageHealthPlugin } from "./storage-health-section";
import { blockedWriteReason, type SettingsWriteState } from "../setting-rows";
import { isInsidePluginFolder } from "../../utils/plugin-folder";
import { addInputClearButton } from "../../utils/input-clear-button";

export interface StorageSettingsPlugin
  extends StorageHealthPlugin, SettingsWriteState {
  app: App;
  settings: RssDashboardSettings;
  manifest: { id: string; dir?: string };
  isReadOnlyStorage: boolean;
  openStorageMigrationModal(): void;
  saveSettings(): Promise<void>;
  getActiveDashboardView(): Promise<{
    leaf: WorkspaceLeaf;
    render(): void;
  } | null>;
  getStorageStatus(): FeedStorageStatus;
  getOrphanedUserStatePath(): Promise<string | null>;
  getMetadataFilePath(): string;
  getUnloadedShardFeedCount(): number;
  previewRepairVaultStorage(): Promise<RepairPreview>;
  repairVaultStorage(): Promise<RepairResult>;
  importPortableDataBundleFromFile(file: File): Promise<ImportResult>;
  exportPortableDataBundle(): Promise<void>;
  importFeedBundleFromFile(file: File): Promise<ImportResult>;
  exportFeedBundle(): Promise<void>;
  importSettingsBundleFromFile(file: File): Promise<ImportResult>;
  exportSettingsBundle(): Promise<void>;
  migrateMetadataToVaultLocation(): Promise<void>;
  revertMetadataToPluginDefault(): Promise<void>;
}

type MediaFolderSettingKey =
  | "defaultMastodonFolder"
  | "defaultYouTubeFolder"
  | "defaultPodcastFolder"
  | "defaultRssFolder"
  | "defaultSmallwebFolder";

interface FolderFieldState {
  pendingStorageFolder: string;
}

interface MetadataFieldState {
  pendingMetadataStorageFolder: string;
  lastSavedMetadataStorageFolder: string;
}

interface BundleAction {
  label: string;
  logName: string;
  failureName: string;
  run(file?: File): Promise<void>;
  import?: boolean;
}

function storageLog(_message: string, _details?: unknown): void {}

function storageError(
  _message: string,
  _error: unknown,
  _details?: unknown,
): void {}

/** Stops a write from a page drawn before storage became read-only. */
function refuseBlockedWrite(plugin: StorageSettingsPlugin): boolean {
  if (!plugin.isStorageWriteBlocked) return false;
  new Notice(blockedWriteReason(plugin));
  return true;
}

/**
 * Shard storage v2 keeps article state in `user-state.json` inside the
 * metadata folder, not the storage folder (ADR 0004). Returns a hint when the
 * feeds sync (visible storage folder) but that state file does not sync.
 */
export function getHiddenUserStateHint(
  settings: Pick<
    RssDashboardSettings,
    "storageMode" | "storageFolder" | "metadataStorageFolder"
  >,
): string | null {
  if (settings.storageMode !== "vault-shards-v2") {
    return null;
  }
  const metadataFolder = resolveMetadataFolder(settings.metadataStorageFolder);
  if (
    isHiddenFromSync(settings.storageFolder) ||
    !isHiddenFromSync(metadataFolder)
  ) {
    return null;
  }
  return `Your feeds sync, but read, starred, and tag state (user-state.json) stays in the hidden folder ${metadataFolder}, which sync tools skip. To sync it too, set Metadata data.json location to a folder without a leading '.'.`;
}

export const PLUGIN_FOLDER_NO_SYNC_NOTE =
  "This folder is inside the plugin's own folder. It stays on this device and does not sync. To sync, move it to a visible vault folder.";

export function withPluginFolderNote(
  description: string,
  folder: string,
  plugin: StorageSettingsPlugin,
): string {
  return folder !== "" &&
    isInsidePluginFolder(folder, plugin.manifest, plugin.app.vault.configDir)
    ? `${description} ${PLUGIN_FOLDER_NO_SYNC_NOTE}`
    : description;
}

export function renderStorageStatus(plugin: StorageSettingsPlugin): string {
  const status = plugin.getStorageStatus();
  const migrationState = status.migrationReady
    ? "Migration ready"
    : status.mode === "vault-shards-v2"
      ? "Shard storage v2 active"
      : status.mode === "vault-shards"
        ? "Shard storage v1 active"
        : "Legacy JSON active";
  return [
    `Mode: ${status.mode}`,
    `Folder: ${status.folder}`,
    `Metadata: ${plugin.getMetadataFilePath()}`,
    `Feeds: ${status.feedCount}`,
    // v2 reports what is on disk in the health check below (#318).
    ...(status.mode === "vault-shards-v2"
      ? []
      : [`Shards: ${status.shardCount}`]),
    migrationState,
    status.lastRepairResult,
  ].join(" • ");
}

function noticeHiddenUserState(plugin: StorageSettingsPlugin): void {
  const hint = getHiddenUserStateHint(plugin.settings);
  if (hint) {
    new Notice(hint, 15000);
  }
}

export function mountDefaultFolderRow(
  setting: Setting,
  plugin: StorageSettingsPlugin,
  key: MediaFolderSettingKey,
  disabled: boolean,
): void {
  setting.addText((text) => {
    text
      .setValue(plugin.settings.media[key] || DEFAULT_SETTINGS.media[key])
      .setDisabled(disabled)
      .onChange(async (value) => {
        if (plugin.isStorageWriteBlocked) return;
        const nextValue = typeof value === "string" ? value.trim() : "";
        // normalizePath returns "/" for an empty path; keep "" so a cleared
        // field means the root, not a feed folder named "/".
        const normalized = normalizePath(nextValue);
        plugin.settings.media[key] = normalized === "/" ? "" : normalized;
        await plugin.saveSettings();
      });
    new FolderSuggest(plugin.app, text.inputEl, plugin.settings.folders);
    addInputClearButton(text.inputEl, { label: "Clear folder" });
  });
}

export function mountResetFolderNamesButton(
  setting: Setting,
  plugin: StorageSettingsPlugin,
  refresh: () => void,
  disabled: boolean,
): void {
  setting.addButton((button) => {
    button.setButtonText("Default folder names").onClick(async () => {
      if (refuseBlockedWrite(plugin)) return;
      const defaults = DEFAULT_SETTINGS.media;
      plugin.settings.media.defaultMastodonFolder =
        defaults.defaultMastodonFolder;
      plugin.settings.media.defaultYouTubeFolder =
        defaults.defaultYouTubeFolder;
      plugin.settings.media.defaultPodcastFolder =
        defaults.defaultPodcastFolder;
      plugin.settings.media.defaultRssFolder = defaults.defaultRssFolder;
      plugin.settings.media.defaultSmallwebFolder =
        defaults.defaultSmallwebFolder;
      await plugin.saveSettings();
      new Notice("Folder names restored to defaults.");
      const view = await plugin.getActiveDashboardView();
      if (view) view.render();
      refresh();
    });
    button.buttonEl.disabled = disabled;
  });
}

/** The mode is fixed; the row explains the three modes. */
export function mountStorageModeRow(
  setting: Setting,
  plugin: StorageSettingsPlugin,
): void {
  const containerEl = setting.settingEl;
  const descFragment = containerEl.win.createFragment();
  const legacyDiv = containerEl.win.createDiv();
  setCssProps(legacyDiv, { "margin-bottom": "10px" });
  legacyDiv.createEl("strong", { text: "Legacy JSON:" });
  legacyDiv.appendText(
    " One large data.json holding feeds, articles, and settings (a deprecated storage mode). It often exceeds the 5 MB sync limit, so it may not sync across devices.",
  );
  descFragment.appendChild(legacyDiv);

  const v1Div = containerEl.win.createDiv();
  setCssProps(v1Div, { "margin-bottom": "10px" });
  v1Div.createEl("strong", { text: "Shard storage v1:" });
  v1Div.appendText(
    " One vault file per feed to improve syncing (a deprecated storage mode). Article state (read, starred) stays inside each feed file, which can still cause minor sync conflicts.",
  );
  descFragment.appendChild(v1Div);

  const v2Div = containerEl.win.createDiv();
  v2Div.createEl("strong", { text: "Shard storage v2:" });
  v2Div.appendText(
    " One vault file per feed for feed content, with article state (read, starred, tags) in a separate user-state.json. Reading or starring an article never rewrites a feed file, which avoids most sync conflicts.",
  );
  descFragment.appendChild(v2Div);

  if (!plugin.isReadOnlyStorage) {
    setting.addDropdown((dropdown) =>
      dropdown
        .addOption("vault-shards-v2", "Shard storage v2")
        .setValue("vault-shards-v2")
        .setDisabled(true),
    );
  }
  // Setting.setDesc routes fragments through a realm-sensitive instanceof.
  setting.descEl.empty();
  setting.descEl.appendChild(descFragment);
}

/** The folder is only staged until Apply. */
export function mountFeedStorageFolderRow(
  setting: Setting,
  plugin: StorageSettingsPlugin,
  refresh: () => void,
  disabled: boolean,
): void {
  const state = { pendingStorageFolder: plugin.settings.storageFolder };
  setting.settingEl.addClass("rss-dashboard-storage-path-setting");
  setting.addText((text) => {
    text
      .setPlaceholder(DEFAULT_FEED_STORAGE_FOLDER)
      .setValue(plugin.settings.storageFolder)
      .setDisabled(disabled)
      .onChange((value) => {
        state.pendingStorageFolder = resolveFeedStorageFolder(value);
        storageLog("Storage folder staged", {
          previousFolder: plugin.settings.storageFolder,
          pendingStorageFolder: state.pendingStorageFolder,
        });
      });
    addInputClearButton(text.inputEl, { label: "Clear folder" });
  });
  addApplyButton(setting, plugin, state, refresh, disabled);
}

export function mountMetadataFolderRow(
  setting: Setting,
  plugin: StorageSettingsPlugin,
  refresh: () => void,
  disabled: boolean,
): void {
  const saved =
    plugin.settings.metadataStorageMode === "vault-location"
      ? (plugin.settings.metadataStorageFolder ?? "")
      : "";
  const state: MetadataFieldState = {
    pendingMetadataStorageFolder: saved,
    lastSavedMetadataStorageFolder: saved,
  };
  setting.settingEl.addClass("rss-dashboard-storage-path-setting");
  setting.addText((text) => {
    text
      .setPlaceholder(
        plugin.settings.metadataStorageFolder?.trim() ||
          DEFAULT_METADATA_FOLDER,
      )
      .setValue(saved)
      .setDisabled(disabled)
      .onChange((value) => {
        state.pendingMetadataStorageFolder = value;
      });
    addInputClearButton(text.inputEl, { label: "Clear folder" });
  });
  addMetadataApplyButton(setting, plugin, state, refresh, disabled);

  const hiddenStateHint = getHiddenUserStateHint(plugin.settings);
  if (hiddenStateHint) {
    setting.descEl.createDiv({
      cls: "rss-dashboard-hidden-user-state-hint",
      text: hiddenStateHint,
    });
  }
}

export function mountLeftoverStateRow(
  setting: Setting,
  plugin: StorageSettingsPlugin,
): void {
  // The native page lays rows out with flex, which overrides `hidden`.
  setting.settingEl.addClass("rss-dashboard-storage-leftover");
  setting.settingEl.hidden = true;
  void plugin.getOrphanedUserStatePath().then((leftoverPath) => {
    if (!leftoverPath) {
      return;
    }
    setting.setDesc(
      `A user-state.json from a previous shard storage v2 setup is still at ${leftoverPath}. It is not read in the current storage mode, and is kept as a backup of read, starred, tagged, and saved state. Delete it manually once you no longer need it.`,
    );
    setting.settingEl.hidden = false;
  });
}

/** Repair and the bundle buttons. Exports stay usable while blocked. */
export function mountStorageActions(
  setting: Setting,
  plugin: StorageSettingsPlugin,
  refresh: () => void,
  disabled: boolean,
): void {
  setting.settingEl.addClass("rss-dashboard-storage-actions");
  addRepairButton(setting, plugin, refresh, disabled);
  addBundleButtons(setting, plugin, disabled);
  if (disabled) {
    setting.controlEl.createDiv({
      cls: "setting-item-description rss-dashboard-storage-actions-reason",
      text: blockedWriteReason(plugin),
    });
  }
}

/** The tooltip repeats the reason shown under the buttons. */
function disableButton(
  button: ButtonComponent,
  plugin: StorageSettingsPlugin,
  disabled: boolean,
): void {
  if (!disabled) return;
  button.setTooltip(blockedWriteReason(plugin));
  button.buttonEl.disabled = true;
}

function addApplyButton(
  setting: Setting,
  plugin: StorageSettingsPlugin,
  state: FolderFieldState,
  refresh: () => void,
  disabled: boolean,
): void {
  setting.addButton((button) => {
    button
      .setButtonText("Apply")
      .setCta()
      .setTooltip("Apply the selected storage mode and/or folder location")
      .onClick(() => {
        void applyStorageSettings(plugin, state, refresh);
      });
    setCssProps(button.buttonEl, {
      "background-color": "#7c5cff",
      color: "#ffffff",
      border: "1px solid #6a4df0",
    });
    disableButton(button, plugin, disabled);
  });
}

async function applyStorageSettings(
  plugin: StorageSettingsPlugin,
  state: FolderFieldState,
  refresh: () => void,
): Promise<void> {
  if (plugin.isReadOnlyStorage) {
    new Notice("Migrate to shard storage v2 before changing storage settings.");
    return;
  }
  if (refuseBlockedWrite(plugin)) return;
  if (plugin.settings.storageMode !== "vault-shards-v2") {
    new Notice("Shard storage v2 is the only supported storage mode.");
    return;
  }
  if (state.pendingStorageFolder === plugin.settings.storageFolder) {
    new Notice("No storage changes to apply.");
    return;
  }
  const unloadedFeedCount = plugin.getUnloadedShardFeedCount();
  if (
    unloadedFeedCount > 0 &&
    !(await confirmStorageFolderChange(plugin, unloadedFeedCount))
  ) {
    return;
  }
  // The state can change while the warning is open.
  if (refuseBlockedWrite(plugin)) return;
  plugin.settings.storageFolder = state.pendingStorageFolder;
  try {
    await plugin.repairVaultStorage();
    state.pendingStorageFolder = plugin.settings.storageFolder;
    noticeHiddenUserState(plugin);
    refresh();
    new Notice(`Storage folder updated to "${state.pendingStorageFolder}".`);
  } catch (error) {
    storageError("Storage folder apply failed", error, {
      pendingStorageFolder: state.pendingStorageFolder,
      mode: plugin.settings.storageMode,
    });
    new Notice(
      `Storage folder update failed${
        error instanceof Error ? `: ${error.message}` : ""
      }`,
    );
  }
}

async function confirmStorageFolderChange(
  plugin: StorageSettingsPlugin,
  unloadedFeedCount: number,
): Promise<boolean> {
  const warningModal = new UnloadedFeedsFolderChangeModal(plugin.app, {
    unloadedFeedCount,
    totalFeedCount: plugin.settings.feeds.length,
  });
  const warningClosed = warningModal.waitForClose();
  warningModal.open();
  return (await warningClosed) === "apply";
}

function addRepairButton(
  setting: Setting,
  plugin: StorageSettingsPlugin,
  refresh: () => void,
  disabled: boolean,
): void {
  setting.addButton((button) => {
    button.setButtonText("Repair/rebuild storage").onClick(() => {
      void runRepairAction(plugin, refresh);
    });
    disableButton(button, plugin, disabled);
  });
}

async function runRepairAction(
  plugin: StorageSettingsPlugin,
  refresh: () => void,
): Promise<void> {
  if (refuseBlockedWrite(plugin)) return;
  storageLog("Clicked repair/rebuild storage", {
    currentMode: plugin.settings.storageMode,
    folder: plugin.settings.storageFolder,
    feedCount: plugin.settings.feeds.length,
  });
  try {
    const preview = await plugin.previewRepairVaultStorage();
    const previewModal = new RepairPreviewModal(plugin.app, preview);
    const previewClosed = previewModal.waitForClose();
    previewModal.open();
    if ((await previewClosed) !== "repair") {
      storageLog("Repair cancelled from preview");
      return;
    }
    if (refuseBlockedWrite(plugin)) return;
    const { skippedFeedCount } = await plugin.repairVaultStorage();
    refresh();
    new Notice(
      skippedFeedCount > 0
        ? `Storage repair completed. ${skippedFeedCount} feeds were skipped because this device has no articles loaded to rebuild them from.`
        : "Storage repair completed.",
    );
  } catch (error) {
    storageError("Repair button action failed", error, {
      currentMode: plugin.settings.storageMode,
      folder: plugin.settings.storageFolder,
    });
    new Notice(
      `Storage repair failed${
        error instanceof Error ? `: ${error.message}` : ""
      }`,
    );
  }
}

function addBundleButtons(
  setting: Setting,
  plugin: StorageSettingsPlugin,
  disabled: boolean,
): void {
  const actions: BundleAction[] = [
    {
      label: "Import portable data bundle",
      logName: "portable data bundle",
      failureName: "Portable data bundle import",
      import: true,
      run: (file) =>
        file
          ? plugin.importPortableDataBundleFromFile(file).then(() => {})
          : Promise.resolve(),
    },
    {
      label: "Export portable data bundle",
      logName: "portable data bundle",
      failureName: "Portable data bundle export",
      run: () => plugin.exportPortableDataBundle(),
    },
    {
      label: "Import feed bundle",
      logName: "Feed bundle",
      failureName: "Feed bundle import",
      import: true,
      run: (file) =>
        file
          ? plugin.importFeedBundleFromFile(file).then(() => {})
          : Promise.resolve(),
    },
    {
      label: "Export feed bundle",
      logName: "Feed bundle",
      failureName: "Feed bundle export",
      run: () => plugin.exportFeedBundle(),
    },
    {
      label: "Import settings bundle",
      logName: "Settings bundle",
      failureName: "Settings bundle import",
      import: true,
      run: (file) =>
        file
          ? plugin.importSettingsBundleFromFile(file).then(() => {})
          : Promise.resolve(),
    },
    {
      label: "Export settings bundle",
      logName: "Settings bundle",
      failureName: "Settings bundle export",
      run: () => plugin.exportSettingsBundle(),
    },
  ];
  for (const action of actions) {
    if (action.import) {
      addImportBundleButton(setting, plugin, action, disabled);
    } else {
      addExportBundleButton(setting, plugin, action);
    }
  }
}

function addImportBundleButton(
  setting: Setting,
  plugin: StorageSettingsPlugin,
  action: BundleAction,
  disabled: boolean,
): void {
  setting.addButton((button) => {
    button.setButtonText(action.label).onClick(() => {
      if (refuseBlockedWrite(plugin)) return;
      const input = activeDocument.body.createEl("input", {
        attr: { type: "file", accept: ".json,.backup,application/json" },
      });
      input.onchange = () => {
        void (async () => {
          const file = input.files?.[0];
          if (!file) return;
          storageLog(`Clicked import ${action.logName}`, {
            currentMode: plugin.settings.storageMode,
            folder: plugin.settings.storageFolder,
          });
          try {
            await action.run(file);
          } catch (error) {
            reportBundleFailure(action, plugin, error);
          }
        })();
      };
      input.click();
    });
    disableButton(button, plugin, disabled);
  });
}

function addExportBundleButton(
  setting: Setting,
  plugin: StorageSettingsPlugin,
  action: BundleAction,
): void {
  setting.addButton((button) =>
    button.setButtonText(action.label).onClick(() => {
      void (async () => {
        storageLog(`Clicked export ${action.logName}`, {
          currentMode: plugin.settings.storageMode,
          folder: plugin.settings.storageFolder,
        });
        try {
          await action.run();
        } catch (error) {
          reportBundleFailure(action, plugin, error);
        }
      })();
    }),
  );
}

function reportBundleFailure(
  action: BundleAction,
  plugin: StorageSettingsPlugin,
  error: unknown,
): void {
  storageError(`${action.failureName} failed`, error, {
    currentMode: plugin.settings.storageMode,
    folder: plugin.settings.storageFolder,
  });
  new Notice(
    error instanceof ImportSaveError
      ? error.message
      : `${action.failureName} failed${
          error instanceof Error ? `: ${error.message}` : ""
        }`,
  );
}

function addMetadataApplyButton(
  setting: Setting,
  plugin: StorageSettingsPlugin,
  state: MetadataFieldState,
  refresh: () => void,
  disabled: boolean,
): void {
  setting.addButton((button) => {
    button
      .setButtonText("Apply metadata location")
      .setTooltip("Apply metadata data.json location change")
      .onClick(() => {
        void (async () => {
          if (refuseBlockedWrite(plugin)) return;
          const metadataChanged =
            state.pendingMetadataStorageFolder.trim() !==
            state.lastSavedMetadataStorageFolder;
          if (!metadataChanged) {
            new Notice("Metadata location is already active.");
            return;
          }
          await commitMetadataStorageFolder(plugin, state);
          refresh();
        })();
      });
    disableButton(button, plugin, disabled);
  });
}

async function commitMetadataStorageFolder(
  plugin: StorageSettingsPlugin,
  state: MetadataFieldState,
): Promise<void> {
  const nextFolder = state.pendingMetadataStorageFolder.trim();
  if (nextFolder === state.lastSavedMetadataStorageFolder) {
    return;
  }
  const previousMode = plugin.settings.metadataStorageMode;
  const previousFolder = plugin.settings.metadataStorageFolder;
  const pluginDefaultPath = `${plugin.app.vault.configDir}/plugins/rss-dashboard/data.json`;
  const previousDataFilePath =
    previousMode === "vault-location"
      ? `${previousFolder}/data.json`
      : pluginDefaultPath;
  try {
    storageLog("Metadata storage folder changed", {
      previousMode,
      previousFolder,
      nextFolder,
    });
    const shouldOfferCleanup = await applyMetadataFolder(
      plugin,
      state,
      nextFolder,
      previousFolder,
    );
    if (!shouldOfferCleanup) {
      return;
    }
    await maybeOfferMetadataCleanup(
      plugin,
      previousDataFilePath,
      pluginDefaultPath,
    );
  } catch (error) {
    plugin.settings.metadataStorageMode = previousMode;
    plugin.settings.metadataStorageFolder = previousFolder;
    state.pendingMetadataStorageFolder =
      previousMode === "vault-location" ? previousFolder : "";
    storageError("Metadata storage folder update failed", error, {
      previousMode,
      previousFolder,
      nextFolder,
    });
    new Notice(
      `Metadata storage update failed${
        error instanceof Error ? `: ${error.message}` : ""
      }`,
    );
    throw error;
  }
}

async function applyMetadataFolder(
  plugin: StorageSettingsPlugin,
  state: MetadataFieldState,
  nextFolder: string,
  previousFolder: string,
): Promise<boolean> {
  if (!nextFolder) {
    if (plugin.settings.metadataStorageMode === "vault-location") {
      const clearModal = new MetadataLocationClearModal(plugin.app, {
        currentLocationLabel: previousFolder,
      });
      const clearClosed = clearModal.waitForClose();
      clearModal.open();
      if (
        (await clearClosed) !== "move-to-trash" ||
        refuseBlockedWrite(plugin)
      ) {
        state.pendingMetadataStorageFolder =
          state.lastSavedMetadataStorageFolder;
        return false;
      }
      await plugin.revertMetadataToPluginDefault();
    }
    plugin.settings.metadataStorageFolder = DEFAULT_METADATA_FOLDER;
    await plugin.saveSettings();
    state.lastSavedMetadataStorageFolder = "";
    state.pendingMetadataStorageFolder = "";
    return true;
  }
  plugin.settings.metadataStorageFolder = nextFolder;
  if (plugin.settings.metadataStorageMode === "vault-location") {
    plugin.settings.metadataStorageMode = "plugin-default";
  }
  await plugin.migrateMetadataToVaultLocation();
  state.lastSavedMetadataStorageFolder = nextFolder;
  state.pendingMetadataStorageFolder = nextFolder;
  return true;
}

async function maybeOfferMetadataCleanup(
  plugin: StorageSettingsPlugin,
  previousDataFilePath: string,
  pluginDefaultPath: string,
): Promise<void> {
  if (
    !previousDataFilePath ||
    normalizePath(previousDataFilePath) === normalizePath(pluginDefaultPath)
  ) {
    return;
  }
  const paths = [previousDataFilePath];
  if (plugin.settings.storageMode === "vault-shards-v2") {
    paths.push(
      previousDataFilePath.replace(/\/data\.json$/i, "/user-state.json"),
    );
  }
  const existingPaths: string[] = [];
  for (const path of paths) {
    if (await vaultFileExists(plugin.app, path)) {
      existingPaths.push(path);
    }
  }
  if (existingPaths.length === 0) {
    return;
  }
  const cleanupModal = new MetadataCleanupModal(plugin.app, {
    previousLocationLabel: previousDataFilePath.replace(/\/data\.json$/i, ""),
  });
  cleanupModal.open();
  const cleanupAction: MetadataCleanupAction =
    await cleanupModal.waitForClose();
  if (cleanupAction !== "delete" || refuseBlockedWrite(plugin)) {
    return;
  }
  await deletePreviousMetadataFiles(plugin, existingPaths, pluginDefaultPath);
}

async function deletePreviousMetadataFiles(
  plugin: StorageSettingsPlugin,
  paths: string[],
  pluginDefaultPath: string,
): Promise<void> {
  let cleanupFailed = false;
  for (const path of paths) {
    try {
      if (normalizePath(path) !== normalizePath(pluginDefaultPath)) {
        await trashVaultFile(plugin.app, path);
      }
    } catch (error) {
      cleanupFailed = true;
      storageError("Failed to delete previous metadata copy", error, { path });
    }
  }
  new Notice(
    cleanupFailed
      ? "Failed to delete one or more previous metadata files."
      : "Previous metadata files deleted.",
  );
}
