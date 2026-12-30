/** Native Storage settings page: every Storage preference, searchable. */
import type {
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionPage,
} from "obsidian";
import {
  renderStagedStorageRecoveryStatus,
  type StorageRecoveryHost,
} from "../components/staged-storage-recovery-status";
import { renderStorageReadOnlyBanner } from "../components/storage-read-only-banner";
import {
  asContainer,
  createRowBuilders,
  type RowBuilders,
} from "./setting-rows";
import {
  type ArticleDeletionHost,
  openRecentlyDeleted,
} from "../views/article-deletion";
import { renderStorageHealthSection } from "./tabs/storage-health-section";
import {
  mountDefaultFolderRow,
  mountFeedStorageFolderRow,
  mountLeftoverStateRow,
  mountMetadataFolderRow,
  mountResetFolderNamesButton,
  mountRepairButton,
  mountStorageModeRow,
  mountStorageStatusRow,
  withPluginFolderNote,
  type StorageSettingsPlugin,
} from "./tabs/storage-settings-sections";

export type StorageSettingsPagePlugin = StorageSettingsPlugin &
  StorageRecoveryHost &
  ArticleDeletionHost;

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
      renderStagedStorageRecoveryStatus(containerEl, plugin);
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

function createDeletedArticlesGroup(
  plugin: Plugin,
  { custom }: RowBuilders,
): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "Deleted articles",
    items: [
      custom(
        "Recently deleted articles",
        "A deleted article is deleted on all your devices. For 30 days, you can restore it here, on the device where you deleted it.",
        (setting) => {
          setting.addButton((button) =>
            button
              .setButtonText("Show")
              .onClick(() => openRecentlyDeleted(plugin)),
          );
        },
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
      custom("Storage status", "", (setting) =>
        mountStorageStatusRow(setting, plugin),
      ),
      ...(plugin.settings.storageMode === "vault-shards-v2"
        ? [healthCheck]
        : []),
      custom("Leftover article state file", "", (setting) =>
        mountLeftoverStateRow(setting, plugin),
      ),
      custom(
        "Repair storage",
        "Write the shard files again from the articles loaded on this device. Use it when the health check finds missing files.",
        (setting, disabled) =>
          mountRepairButton(setting, plugin, refresh, disabled),
      ),
      {
        name: "Import and export",
        desc: "To back up your data or move it to another device, use the Import/Export page of these settings.",
      },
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
      createDeletedArticlesGroup(plugin, rows),
      createStatusGroup(plugin, rows, refresh),
    ],
  };
}
