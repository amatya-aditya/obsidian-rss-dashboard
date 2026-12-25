/** Native Import/Export page with searchable automatic backup preferences. */
import type {
  Setting,
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionPage,
} from "obsidian";
import { VaultFolderSuggest } from "../components/folder-suggest";
import {
  DEFAULT_BACKUP_FOLDER,
  resolveBackupFolder,
} from "../services/storage-defaults";
import { addInputClearButton } from "../utils/input-clear-button";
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
const KEYS = ["import-export.feedList", "import-export.fullBackup"] as const;

const BINDINGS: Record<string, Binding<Plugin>> = {
  [KEYS[0]]: {
    read: (plugin) => plugin.settings.autoBackup.feedList,
    write: async (plugin, value) => {
      plugin.settings.autoBackup.feedList = !!value;
      await plugin.saveSettings();
    },
  },
  [KEYS[1]]: {
    read: (plugin) => plugin.settings.autoBackup.fullBackup,
    write: async (plugin, value) => {
      plugin.settings.autoBackup.fullBackup = !!value;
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
      renderStagedStorageRecoveryStatus(setting.settingEl, plugin);
      renderImportExportSettingsSections(setting.settingEl, plugin);
    },
  };
  return {
    type: "group",
    heading: "Actions",
    items: [actions],
  };
}

/** Saves when the field is left, so no folder is made for a half-typed name. */
function addBackupFolderInput(
  plugin: Plugin,
  setting: Setting,
  disabled: boolean,
): void {
  setting.setClass("rss-dashboard-settings-full-width");
  setting.addText((text) => {
    const { inputEl } = text;
    text
      .setPlaceholder(DEFAULT_BACKUP_FOLDER)
      .setValue(plugin.settings.autoBackup.folder)
      .setDisabled(disabled);
    inputEl.addEventListener("change", () => {
      const { autoBackup } = plugin.settings;
      if (!plugin.isStorageWriteBlocked) {
        const folder = resolveBackupFolder(text.getValue());
        const saved = folder === DEFAULT_BACKUP_FOLDER ? "" : folder;
        if (saved !== autoBackup.folder) {
          autoBackup.folder = saved;
          void plugin.saveSettings();
        }
      }
      text.setValue(autoBackup.folder);
    });
    new VaultFolderSuggest(plugin.app, inputEl);
    addInputClearButton(inputEl, { label: "Clear folder" });
  });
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
        name: "How backups work",
        desc: "Backups go to a folder in your vault, which stays when you uninstall the plugin. There is one copy of each file, and a new backup replaces it.",
        searchable: false,
      },
      rows.toggle(
        "Back up feed list",
        "Saves your feeds and folders to feeds.opml.backup when the plugin starts, and again when it closes if they changed.",
        KEYS[0],
      ),
      rows.toggle(
        "Back up everything",
        "Saves settings, feeds, articles and article state to rss-dashboard-portable-bundle.json, once a day. The file can be large, and a synced folder uploads it each time.",
        KEYS[1],
      ),
      rows.custom(
        "Backup folder",
        "Vault folder for both files. Files already in the old folder stay there.",
        (setting, disabled) => addBackupFolderInput(plugin, setting, disabled),
      ),
    ],
  };
  return {
    type: "page",
    name: "Import/Export",
    items: [automaticBackups, actionsGroup(plugin)],
  };
}
