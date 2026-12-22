/** Native Import/Export page with searchable automatic backup preferences. */
import type {
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionPage,
} from "obsidian";
import {
  createRowBuilders,
  writeBoundValue,
  type Binding,
  type SettingsWriteState,
} from "./setting-rows";
import { renderImportExportSettingsSections } from "./tabs/import-export-settings-sections";
import { renderStagedStorageRecoveryStatus } from "../components/staged-storage-recovery-status";
import type {
  ImportExportSettingsPlugin,
  ImportModalPlugin,
} from "./tabs/import-export-settings-plugin";

type Plugin = ImportExportSettingsPlugin &
  ImportModalPlugin &
  SettingsWriteState;
const KEYS = [
  "import-export.backupDataJson",
  "import-export.backupOpml",
  "import-export.backupUserdata",
] as const;

const BINDINGS: Record<string, Binding<Plugin>> = {
  [KEYS[0]]: {
    read: (plugin) => plugin.settings.autoBackup.backupDataJson,
    write: async (plugin, value) => {
      plugin.settings.autoBackup.backupDataJson = !!value;
      await plugin.saveSettings();
    },
  },
  [KEYS[1]]: {
    read: (plugin) => plugin.settings.autoBackup.backupOpml,
    write: async (plugin, value) => {
      plugin.settings.autoBackup.backupOpml = !!value;
      await plugin.saveSettings();
    },
  },
  [KEYS[2]]: {
    read: (plugin) => plugin.settings.autoBackup.backupUserdata,
    write: async (plugin, value) => {
      plugin.settings.autoBackup.backupUserdata = !!value;
      await plugin.saveSettings();
    },
  },
};

export function isImportExportSettingKey(key: string): boolean {
  return key.startsWith("import-export.");
}

export function readImportExportSettingValue(
  plugin: Plugin,
  key: string,
): unknown {
  return BINDINGS[key]?.read(plugin);
}

export function writeImportExportSettingValue(
  plugin: Plugin,
  key: string,
  value: unknown,
): Promise<boolean> {
  return writeBoundValue(BINDINGS, plugin, key, value);
}

function actionsGroup(plugin: Plugin): SettingDefinitionGroup {
  const actions: SettingDefinition = {
    name: "Import and export actions",
    searchable: false,
    render: (setting) => {
      setting.settingEl.empty();
      setting.settingEl.removeClass("setting-item");
      setting.settingEl.addClass(
        "rss-dashboard-import-export-native",
        "rss-dashboard-settings-reviewed",
      );
      renderStagedStorageRecoveryStatus(setting.settingEl, {
        issues: plugin.stagedArrivalRecoveryIssues,
        onRetry: () => void plugin.retryStagedStorageRecovery(),
      });
      renderImportExportSettingsSections(setting.settingEl, plugin, false);
    },
  };
  return {
    type: "group",
    heading: "Actions",
    items: [actions],
  };
}

export function createImportExportSettingsPage(
  plugin: Plugin,
): SettingDefinitionPage {
  const rows = createRowBuilders(plugin);
  const automaticBackups: SettingDefinitionGroup = {
    type: "group",
    heading: "Automatic backups",
    items: [
      {
        name: "Backup timing",
        desc: "Automatic backup copies of your data files. A backup is written on the first meaningful change in each session, again when the plugin unloads only if later changes made it stale, and before a storage migration to v2.",
        searchable: false,
      },
      rows.toggle(
        "Back up data.json",
        "Saves a copy to data.json.backup beside data.json: in the plugin folder, or in the metadata folder when a metadata location is set.",
        KEYS[0],
      ),
      rows.toggle(
        "Back up feeds (feeds.opml)",
        "Saves a copy to feeds.opml.backup in the plugin folder.",
        KEYS[1],
      ),
      rows.toggle(
        "Back up user preferences",
        "Saves a copy to rss-dashboard-user-preferences.json.backup in the plugin folder.",
        KEYS[2],
      ),
    ],
  };
  return {
    type: "page",
    name: "Import/Export",
    items: [automaticBackups, actionsGroup(plugin)],
  };
}
