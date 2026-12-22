/** Native Storage settings page: every Storage preference, searchable. */
import type {
  Setting,
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionPage,
} from "obsidian";
import { renderStagedStorageRecoveryStatus } from "../components/staged-storage-recovery-status";
import { renderStorageReadOnlyBanner } from "../components/storage-read-only-banner";
import { createRowBuilders, type RowBuilders } from "./setting-rows";
import { renderStorageHealthSection } from "./tabs/storage-health-section";
import {
  mountDefaultFolderRow,
  mountFeedStorageFolderRow,
  mountLeftoverStateRow,
  mountMetadataFolderRow,
  mountResetFolderNamesButton,
  mountStorageActions,
  mountStorageModeRow,
  renderStorageStatus,
  withPluginFolderNote,
  type StorageSettingsPlugin,
} from "./tabs/storage-settings-sections";

export type StorageSettingsPagePlugin = StorageSettingsPlugin & {
  stagedArrivalRecoveryIssues?: readonly string[];
  retryStagedStorageRecovery(): Promise<void>;
};

type Plugin = StorageSettingsPagePlugin;

const DEFAULT_FOLDER_ROWS = [
  ["Mastodon", "defaultMastodonFolder"],
  ["YouTube", "defaultYouTubeFolder"],
  ["podcast", "defaultPodcastFolder"],
  ["RSS", "defaultRssFolder"],
  ["smallweb", "defaultSmallwebFolder"],
] as const;

function hidden(definition: SettingDefinition): SettingDefinition {
  return { ...definition, searchable: false };
}

/** Empties a row so it can hold other content without row styling. */
function asContainer(setting: Setting): HTMLElement {
  setting.settingEl.empty();
  setting.settingEl.removeClass("setting-item");
  return setting.settingEl;
}

/** Recovery status and the read-only banner, only when they apply. */
function createStatusBanners(
  plugin: Plugin,
  { custom }: RowBuilders,
): SettingDefinitionGroup[] {
  if (
    !plugin.isReadOnlyStorage &&
    !plugin.stagedArrivalRecoveryIssues?.length
  ) {
    return [];
  }
  const banner = hidden(
    custom("Storage notices", "", (setting) => {
      const containerEl = asContainer(setting);
      containerEl.addClass("rss-dashboard-settings-surface");
      renderStagedStorageRecoveryStatus(containerEl, {
        issues: plugin.stagedArrivalRecoveryIssues,
        onRetry: () => void plugin.retryStagedStorageRecovery(),
      });
      renderStorageReadOnlyBanner(containerEl, {
        isReadOnly: plugin.isReadOnlyStorage,
        storageMode: plugin.settings.storageMode,
        onMigrate: () => plugin.openStorageMigrationModal(),
        onExport: () => void plugin.exportPortableDataBundle(),
      });
    }),
  );
  return [{ type: "group", items: [banner] }];
}

function createStorageGroup(
  plugin: Plugin,
  { custom }: RowBuilders,
  refresh: () => void,
): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "Storage",
    items: [
      custom(
        "Feed storage mode",
        "Shard storage v2 is the supported mode.",
        (setting) => mountStorageModeRow(setting, plugin),
      ),
      custom(
        "Feed storage folder",
        withPluginFolderNote(
          "Vault folder for per-feed shard files. A change takes effect only after you apply it. Adding a '.' prefix to the path will hide the folder. The '.' must be removed for Obsidian sync to work properly.",
          plugin.settings.storageFolder,
          plugin,
        ),
        (setting, disabled) =>
          mountFeedStorageFolderRow(setting, plugin, refresh, disabled),
      ),
    ],
  };
}

function createMetadataGroup(
  plugin: Plugin,
  { custom }: RowBuilders,
  refresh: () => void,
): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "Metadata storage",
    items: [
      custom(
        "Metadata data.json location",
        withPluginFolderNote(
          "Optional vault folder for metadata data.json. Leave empty to keep metadata in the plugin folder. A change takes effect only when you click Apply metadata location. Article state (user-state.json) is always stored in this folder, or in .rss-dashboard-data when the field is empty, and Shard storage v2 is the only mode that reads it. After you move to a new folder, you can delete the previous data.json and, in v2, user-state.json, or keep them as a backup. Outside v2, an orphaned user-state.json is kept as a backup. Clearing the field moves the vault data.json to the trash after you confirm. Use a folder without a '.' prefix for Obsidian Sync.",
          plugin.settings.metadataStorageFolder?.trim() ?? "",
          plugin,
        ),
        (setting, disabled) =>
          mountMetadataFolderRow(setting, plugin, refresh, disabled),
      ),
    ],
  };
}

function createDefaultFoldersGroup(
  plugin: Plugin,
  { custom }: RowBuilders,
  refresh: () => void,
): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "Default folders",
    items: [
      ...DEFAULT_FOLDER_ROWS.map(([kind, key]) =>
        custom(
          `Default ${kind} folder`,
          `Folder for new ${kind} feeds. Existing feeds keep their folder. An empty value means the vault root.`,
          (setting, disabled) =>
            mountDefaultFolderRow(setting, plugin, key, disabled),
        ),
      ),
      hidden(
        custom(
          "Reset folder names",
          "Restore all folder names to their out-of-the-box defaults.",
          (setting, disabled) =>
            mountResetFolderNamesButton(setting, plugin, refresh, disabled),
        ),
      ),
    ],
  };
}

/** Status and buttons: on the page, never in Settings search. */
function createStatusGroup(
  plugin: Plugin,
  { custom }: RowBuilders,
  refresh: () => void,
): SettingDefinitionGroup {
  const healthCheck = custom("Storage health check", "", (setting) => {
    // The health section builds its own rows, so this one is only their box.
    renderStorageHealthSection(asContainer(setting), plugin);
  });
  return {
    type: "group",
    heading: "Status and actions",
    items: [
      custom("Storage status", "", (setting) => {
        setting.setDesc(renderStorageStatus(plugin));
      }),
      ...(plugin.settings.storageMode === "vault-shards-v2"
        ? [healthCheck]
        : []),
      custom("Leftover article state file", "", (setting) =>
        mountLeftoverStateRow(setting, plugin),
      ),
      custom(
        "Storage actions",
        "Repair shard files, or import/export a portable data bundle (everything), a feed bundle (feeds, folders, tags, articles, and article state — no app settings), or a settings bundle (app preferences, including storage settings) for desktop/mobile transfer workflows.",
        (setting, disabled) =>
          mountStorageActions(setting, plugin, refresh, disabled),
      ),
    ].map(hidden),
  };
}

export function createStorageSettingsPage(
  plugin: Plugin,
  refresh: () => void = () => {},
): SettingDefinitionPage {
  const rows = createRowBuilders(plugin);
  return {
    type: "page",
    name: "Storage",
    items: [
      ...createStatusBanners(plugin, rows),
      createStorageGroup(plugin, rows, refresh),
      createMetadataGroup(plugin, rows, refresh),
      createDefaultFoldersGroup(plugin, rows, refresh),
      createStatusGroup(plugin, rows, refresh),
    ],
  };
}
