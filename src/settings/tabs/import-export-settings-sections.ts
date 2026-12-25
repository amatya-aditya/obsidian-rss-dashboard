/** Focused renderers for the Import/Export settings page. */
import { createSettingsGroup } from "../settings-layout";
import { App, Notice, Setting } from "obsidian";
import { AccessibleModal } from "../../utils/accessible-modal";
import { ImportOpmlModal } from "../../modals/import-opml-modal";
import { ImportStarredModal } from "../../modals/import-starred-modal";
import { ImportSuccessModal } from "../../modals/import-success-modal";
import {
  importFailureNotice,
  type ImportResult,
} from "../../services/import-confirmation-model";
import { settingsUiCompatibility } from "../settings-ui-compat";
import type {
  ImportExportSettingsPlugin,
  ImportModalPlugin,
} from "./import-export-settings-plugin";

export class FactoryResetConfirmModal extends AccessibleModal {
  private confirmed = false;
  private resolvePromise: ((value: boolean) => void) | null = null;

  constructor(app: App) {
    super(app);
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();

    this.modalEl.addClass("rss-dashboard-modal");
    this.modalEl.addClass("rss-dashboard-modal-container");

    contentEl.createEl("h2", { text: "Factory reset?" });
    contentEl.createEl("p", {
      text: "This restores all plugin settings to their default values and removes your feeds, restores folders and tags to their defaults, and clears plugin-managed local state.",
    });
    contentEl.createEl("p", {
      text: "Existing backup files and saved article markdown files in your vault will not be deleted.",
    });

    const buttonsSetting = new Setting(contentEl);
    buttonsSetting.controlEl.addClass("rss-dashboard-modal-buttons");
    buttonsSetting
      .addButton((btn) =>
        btn.setButtonText("Cancel").onClick(() => {
          this.confirmed = false;
          this.close();
        }),
      )
      .addButton((btn) => {
        btn.setButtonText("Factory reset");
        settingsUiCompatibility.markDestructive(btn);
        btn.onClick(() => {
          this.confirmed = true;
          this.close();
        });
      });
  }

  onClose() {
    const { contentEl } = this;
    contentEl.empty();
    this.resolvePromise?.(this.confirmed);
  }

  waitForClose(): Promise<boolean> {
    return new Promise((resolve) => {
      this.resolvePromise = resolve;
    });
  }
}

// ── Section renderers ─────────────────────────────────────────────────────────

/** Brings an open dashboard forward; the import has succeeded either way. */
async function revealDashboard(
  plugin: ImportExportSettingsPlugin,
): Promise<void> {
  try {
    const view = await plugin.getActiveDashboardView();
    if (view) await plugin.app.workspace.revealLeaf(view.leaf);
  } catch (error) {
    console.error("[RSS Dashboard] Could not show the dashboard:", error);
  }
}

/** What the import, export and copy buttons do for one kind of file. */
interface ImportExportFileType {
  id: string;
  name: string;
  desc: string;
  importLabel: string;
  exportLabel: string;
  copyLabel: string;
  startImport: () => void;
  exportFile: () => void;
  copyFile: () => void;
}

type ActionsPlugin = ImportExportSettingsPlugin & ImportModalPlugin;

/** Asks for a JSON file, imports it, and confirms once it is committed. */
function pickJsonImport(
  plugin: ActionsPlugin,
  options: {
    importFile: (file: File) => Promise<ImportResult>;
    success: string;
    failureNotice: (error: unknown) => string;
    beforeSuccess?: () => Promise<void>;
  },
): void {
  const input = activeDocument.body.createEl("input", {
    attr: { type: "file", accept: ".json,.backup,application/json" },
  });
  input.onchange = () => {
    void (async () => {
      const file = input.files?.[0];
      if (!file || plugin.isStorageWriteBlocked) return;
      try {
        const result = await options.importFile(file);
        if (result !== "committed") return;
        await options.beforeSuccess?.();
        new ImportSuccessModal(plugin.app, options.success).open();
      } catch (e) {
        new Notice(options.failureNotice(e));
      }
    })();
  };
  input.click();
}

function bundleFailureNotice(bundle: string): (error: unknown) => string {
  return (error) =>
    `${bundle} import failed: ${error instanceof Error ? error.message : "invalid file"}`;
}

function bundleFileTypes(
  plugin: ActionsPlugin,
): [ImportExportFileType, ...ImportExportFileType[]] {
  return [
    {
      id: "portable-bundle",
      name: "Portable data bundle",
      desc: "Everything: settings, feeds, folders, tags, articles and article state. Use it for a full backup or to move to another device. Exports as rss-dashboard-portable-bundle.json",
      importLabel: "Import portable data bundle",
      exportLabel: "Export portable data bundle",
      copyLabel: "Copy portable data bundle to clipboard",
      startImport: () =>
        pickJsonImport(plugin, {
          importFile: (file) => plugin.importPortableDataBundleFromFile(file),
          success: "Portable data bundle imported successfully!",
          failureNotice: bundleFailureNotice("Portable data bundle"),
        }),
      exportFile: () => void plugin.exportPortableDataBundle(),
      copyFile: () => void plugin.copyPortableDataBundleToClipboard(),
    },
    {
      id: "feed-bundle",
      name: "Feed bundle",
      desc: "Feeds, folders, tags, articles, and article state — no app settings. Exports as rss-dashboard-feed-bundle.json",
      importLabel: "Import feed bundle",
      exportLabel: "Export feed bundle",
      copyLabel: "Copy feed bundle to clipboard",
      startImport: () =>
        pickJsonImport(plugin, {
          importFile: (file) => plugin.importFeedBundleFromFile(file),
          success: "Feed bundle imported successfully!",
          failureNotice: bundleFailureNotice("Feed bundle"),
        }),
      exportFile: () => void plugin.exportFeedBundle(),
      copyFile: () => void plugin.copyFeedBundleToClipboard(),
    },
    {
      id: "settings-bundle",
      name: "App preferences",
      desc: "All app preferences, including storage settings — no feeds, folders, tags, or articles. Exports as rss-dashboard-settings-bundle.json",
      importLabel: "Import settings bundle",
      exportLabel: "Export settings bundle",
      copyLabel: "Copy settings bundle to clipboard",
      startImport: () =>
        pickJsonImport(plugin, {
          importFile: (file) => plugin.importSettingsBundleFromFile(file),
          success: "Settings bundle imported successfully!",
          failureNotice: bundleFailureNotice("Settings bundle"),
        }),
      exportFile: () => void plugin.exportSettingsBundle(),
      copyFile: () => void plugin.copySettingsBundleToClipboard(),
    },
  ];
}

function otherFileTypes(plugin: ActionsPlugin): ImportExportFileType[] {
  return [
    {
      id: "opml",
      name: "Feed list (OPML)",
      desc: "Your feed addresses and folders, in a format other feed readers can open. Import offers update, which adds new feeds, and replace, which replaces all feeds and folders with the file's.",
      importLabel: "Import OPML/XML",
      exportLabel: "Export OPML",
      copyLabel: "Copy feeds.opml to clipboard",
      startImport: () => new ImportOpmlModal(plugin.app, plugin).open(),
      exportFile: () => plugin.exportOpml(),
      copyFile: () => void plugin.copyOpmlToClipboard(),
    },
    {
      id: "user-preferences",
      name: "User preferences file",
      desc: "Plugin preferences only. Exports as rss-dashboard-user-preferences.json",
      importLabel: "Import user preferences",
      exportLabel: "Export user preferences",
      copyLabel: "Copy user preferences to clipboard",
      startImport: () =>
        pickJsonImport(plugin, {
          importFile: (file) => plugin.importUserSettingsJsonFromFile(file),
          success: "User preferences imported successfully!",
          failureNotice: importFailureNotice,
        }),
      exportFile: () => void plugin.exportUserSettingsJson(),
      copyFile: () => void plugin.copyUserSettingsJsonToClipboard(),
    },
    {
      id: "legacy-data",
      name: "Legacy data.json",
      desc: "Your full data as one file in the older format: preferences, folders, feeds, and stored articles. With shard storage it does not match the small data.json in your vault. For a full backup, use the portable data bundle.",
      importLabel: "Import legacy data.json",
      exportLabel: "Export legacy data.json",
      copyLabel: "Copy legacy data.json to clipboard",
      startImport: () =>
        pickJsonImport(plugin, {
          importFile: (file) => plugin.importLegacyDataJsonFromFile(file),
          success:
            "Data imported successfully! Your dashboard has been updated.",
          failureNotice: importFailureNotice,
          beforeSuccess: () => revealDashboard(plugin),
        }),
      exportFile: () => void plugin.exportDataJson(),
      copyFile: () => void plugin.copyDataJsonToClipboard(),
    },
  ];
}

function renderFileActions(
  actions: Setting,
  plugin: ActionsPlugin,
  fileType: ImportExportFileType,
): void {
  actions.controlEl.empty();
  actions
    .addButton((button) =>
      button
        .setIcon("upload")
        .setDisabled(Boolean(plugin.isStorageWriteBlocked))
        .setButtonText(fileType.importLabel)
        .onClick(() => {
          if (!plugin.isStorageWriteBlocked) fileType.startImport();
        }),
    )
    .addButton((button) =>
      button
        .setIcon("download")
        .setDisabled(Boolean(plugin.isStagedArrivalReadOnly))
        .setButtonText(fileType.exportLabel)
        .onClick(() => {
          if (!plugin.isStagedArrivalReadOnly) fileType.exportFile();
        }),
    )
    .addButton((button) =>
      button
        .setIcon("copy")
        .setDisabled(Boolean(plugin.isStagedArrivalReadOnly))
        .setTooltip(fileType.copyLabel)
        .onClick(() => {
          if (!plugin.isStagedArrivalReadOnly) fileType.copyFile();
        }),
    );

  const [, ...exportAndCopy] = Array.from(actions.controlEl.children);
  actions.controlEl
    .createDiv({ cls: "rss-dashboard-settings-export-pair" })
    .append(...exportAndCopy);
}

function renderFileSection(
  containerEl: HTMLElement,
  plugin: ActionsPlugin,
): void {
  const [portableBundle, ...others] = bundleFileTypes(plugin);
  const fileTypes = [portableBundle, ...others, ...otherFileTypes(plugin)];
  const section = createSettingsGroup(containerEl);
  const picker = new Setting(section).setName("File type");
  picker.descEl.setAttribute("aria-live", "polite");
  const actions = new Setting(section);
  actions.settingEl.addClass("rss-dashboard-import-export-actions");

  const show = (fileType: ImportExportFileType) => {
    picker.setDesc(fileType.desc);
    renderFileActions(actions, plugin, fileType);
  };
  picker.addDropdown((dropdown) => {
    dropdown.selectEl.setAttribute("aria-label", "File type");
    for (const { id, name } of fileTypes) dropdown.addOption(id, name);
    dropdown.setValue(portableBundle.id).onChange((id) => {
      const fileType = fileTypes.find((candidate) => candidate.id === id);
      if (fileType) show(fileType);
    });
  });
  show(portableBundle);
}

function renderStarredSection(
  containerEl: HTMLElement,
  plugin: ImportExportSettingsPlugin & ImportModalPlugin,
): void {
  // ── Starred imports ──────────────────────────────────────────────────────
  const starredSection = createSettingsGroup(containerEl);
  new Setting(starredSection)
    .setName("Starred imports")
    .setDesc(
      "Import starred articles from a Google Reader-compatible starred.json export. Feeds you don't already subscribe to are created in the New-feed folder (default: Starred imports). Import labels as tags is on by default. Label-derived tags come from the export's Inoreader labels.",
    )
    .setHeading();

  const starredActionsSetting = new Setting(starredSection);
  starredActionsSetting.settingEl.addClass(
    "rss-dashboard-import-export-actions",
  );
  starredActionsSetting.addButton((button) =>
    button
      .setIcon("star")
      .setDisabled(Boolean(plugin.isStorageWriteBlocked))
      .setButtonText("Import starred articles")
      .onClick(() => {
        if (plugin.isStorageWriteBlocked) return;
        new ImportStarredModal(plugin.app, plugin).open();
      }),
  );
}

function renderFactoryResetSection(
  containerEl: HTMLElement,
  plugin: ImportExportSettingsPlugin,
): void {
  // ── Factory Reset ─────────────────────────────────────────────────────────
  const factoryResetSection = createSettingsGroup(containerEl);
  new Setting(factoryResetSection)
    .setName("Factory reset")
    .setDesc(
      "Restore all plugin settings to their default values, remove your feeds, reset folders and tags to their defaults, and clear plugin-managed data. Existing backup files and saved article markdown files are left untouched.",
    )
    .setHeading();

  const factoryResetActions = new Setting(factoryResetSection);
  factoryResetActions.settingEl.addClass("rss-dashboard-import-export-actions");
  factoryResetActions.addButton((button) => {
    button.setIcon("rotate-ccw").setButtonText("Factory reset");
    settingsUiCompatibility.markDestructive(button);
    button.setDisabled(Boolean(plugin.isStorageWriteBlocked));
    button.onClick(() => {
      if (plugin.isStorageWriteBlocked) return;
      void (async () => {
        const confirmModal = new FactoryResetConfirmModal(plugin.app);
        confirmModal.open();
        const shouldReset = await confirmModal.waitForClose();
        if (!shouldReset || plugin.isStorageWriteBlocked) {
          return;
        }

        await plugin.performFactoryReset();
      })();
    });
  });
}

export function renderImportExportSettingsSections(
  containerEl: HTMLElement,
  plugin: ImportExportSettingsPlugin & ImportModalPlugin,
): void {
  renderFileSection(containerEl, plugin);
  renderStarredSection(containerEl, plugin);
  renderFactoryResetSection(containerEl, plugin);
}
