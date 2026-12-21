/** Focused renderers for the Import/Export settings tab. */
import { createSettingsGroup } from "../settings-layout";
import { App, Notice, Setting } from "obsidian";
import { AccessibleModal } from "../../utils/accessible-modal";
import { ImportOpmlModal } from "../../modals/import-opml-modal";
import { ImportStarredModal } from "../../modals/import-starred-modal";
import { ImportSuccessModal } from "../../modals/import-success-modal";
import type { RssDashboardSettings } from "../../types/types";
import type { DeepPartial } from "../../types/deep-partial";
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

function renderLegacyDataSection(
  containerEl: HTMLElement,
  plugin: ImportExportSettingsPlugin,
): void {
  // ── data.json ─────────────────────────────────────────────────────────────
  const dataSection = createSettingsGroup(containerEl);
  new Setting(dataSection)
    .setName("Backup & restore (data.json)")
    .setDesc(
      'Import or export your full dashboard dataset as a single flat JSON file, including preferences, folders, feeds, and stored article retrievals. This is always the full legacy-format file, even when Shard storage is enabled — it will not match the small pointer file named data.json in your vault in that mode. Use "Portable data bundle" below for a bundle that matches shard storage.',
    )
    .setHeading();

  const dataActionsSetting = new Setting(dataSection);
  dataActionsSetting.settingEl.addClass("rss-dashboard-import-export-actions");
  dataActionsSetting
    .addButton((button) =>
      button
        .setIcon("upload")
        .setDisabled(Boolean(plugin.isStorageWriteBlocked))
        .setButtonText("Import legacy data.json")
        .onClick(() => {
          if (plugin.isStorageWriteBlocked) return;
          const input = activeDocument.body.createEl("input", {
            attr: { type: "file", accept: ".json,.backup,application/json" },
          });
          input.onchange = () => {
            void (async () => {
              if (plugin.isStorageWriteBlocked) return;
              const file = input.files?.[0];
              if (!file) return;
              const text = await file.text();
              try {
                const data = JSON.parse(
                  text,
                ) as DeepPartial<RssDashboardSettings>;
                if (plugin.isStorageWriteBlocked) return;
                plugin.settings = Object.assign({}, plugin.settings, data);
                // The imported file replaces the feed list, so feeds it lacks
                // keep their article state rather than counting as removed
                // (issue #374).
                await plugin.saveSettings({ replacesFeedList: true });
                const view = await plugin.getActiveDashboardView();
                if (view) {
                  await plugin.app.workspace.revealLeaf(view.leaf);
                  view.render();
                }
                new ImportSuccessModal(
                  plugin.app,
                  "Data imported successfully! Your dashboard has been updated.",
                ).open();
              } catch {
                new Notice("Import failed: invalid or corrupted data file.");
              }
            })();
          };
          input.click();
        }),
    )
    .addButton((button) =>
      button
        .setIcon("download")
        .setDisabled(Boolean(plugin.isStagedArrivalReadOnly))
        .setButtonText("Export legacy data.json")
        .onClick(() => {
          if (plugin.isStagedArrivalReadOnly) return;
          void plugin.exportDataJson();
        }),
    )
    .addButton((button) =>
      button
        .setIcon("copy")
        .setDisabled(Boolean(plugin.isStagedArrivalReadOnly))
        .setTooltip("Copy legacy data.json to clipboard")
        .onClick(() => {
          if (plugin.isStagedArrivalReadOnly) return;
          void plugin.copyDataJsonToClipboard();
        }),
    );
}

function renderPortableBundleSection(
  containerEl: HTMLElement,
  plugin: ImportExportSettingsPlugin,
): void {
  // ── Portable data bundle ────────────────────────────────────────────────────────────
  const portableBundleSection = createSettingsGroup(containerEl);
  new Setting(portableBundleSection)
    .setName("Portable data bundle")
    .setDesc(
      "Import or export a portable data bundle (a feed bundle and a settings bundle together) for cross-device migration. Exports as rss-dashboard-portable-bundle.json",
    )
    .setHeading();

  const portableBundleActions = new Setting(portableBundleSection);
  portableBundleActions.settingEl.addClass(
    "rss-dashboard-import-export-actions",
  );
  portableBundleActions
    .addButton((button) =>
      button
        .setIcon("upload")
        .setDisabled(Boolean(plugin.isStorageWriteBlocked))
        .setButtonText("Import portable data bundle")
        .onClick(() => {
          if (plugin.isStorageWriteBlocked) return;
          const input = activeDocument.body.createEl("input", {
            attr: { type: "file", accept: ".json,.backup,application/json" },
          });
          input.onchange = () => {
            void (async () => {
              const file = input.files?.[0];
              if (!file || plugin.isStorageWriteBlocked) return;
              try {
                const result =
                  await plugin.importPortableDataBundleFromFile(file);
                if (result !== "committed") return;
                new ImportSuccessModal(
                  plugin.app,
                  "Portable data bundle imported successfully!",
                ).open();
              } catch (e) {
                new Notice(
                  `Portable data bundle import failed: ${e instanceof Error ? e.message : "invalid file"}`,
                );
              }
            })();
          };
          input.click();
        }),
    )
    .addButton((button) =>
      button
        .setIcon("download")
        .setDisabled(Boolean(plugin.isStagedArrivalReadOnly))
        .setButtonText("Export portable data bundle")
        .onClick(() => {
          if (plugin.isStagedArrivalReadOnly) return;
          void plugin.exportPortableDataBundle();
        }),
    )
    .addButton((button) =>
      button
        .setIcon("copy")
        .setDisabled(Boolean(plugin.isStagedArrivalReadOnly))
        .setTooltip("Copy portable data bundle to clipboard")
        .onClick(() => {
          if (plugin.isStagedArrivalReadOnly) return;
          void plugin.copyPortableDataBundleToClipboard();
        }),
    );
}

function renderFeedBundleSection(
  containerEl: HTMLElement,
  plugin: ImportExportSettingsPlugin,
): void {
  // ── Feed bundle ───────────────────────────────────────────────────────────
  const feedBundleSection = createSettingsGroup(containerEl);
  new Setting(feedBundleSection)
    .setName("Feed bundle")
    .setDesc(
      "Import or export feeds, folders, tags, articles, and article state — no app settings. Exports as rss-dashboard-feed-bundle.json",
    )
    .setHeading();

  const feedBundleActions = new Setting(feedBundleSection);
  feedBundleActions.settingEl.addClass("rss-dashboard-import-export-actions");
  feedBundleActions
    .addButton((button) =>
      button
        .setIcon("upload")
        .setDisabled(Boolean(plugin.isStorageWriteBlocked))
        .setButtonText("Import feed bundle")
        .onClick(() => {
          if (plugin.isStorageWriteBlocked) return;
          const input = activeDocument.body.createEl("input", {
            attr: { type: "file", accept: ".json,.backup,application/json" },
          });
          input.onchange = () => {
            void (async () => {
              const file = input.files?.[0];
              if (!file || plugin.isStorageWriteBlocked) return;
              try {
                const result = await plugin.importFeedBundleFromFile(file);
                if (result !== "committed") return;
                new ImportSuccessModal(
                  plugin.app,
                  "Feed bundle imported successfully!",
                ).open();
              } catch (e) {
                new Notice(
                  `Feed bundle import failed: ${e instanceof Error ? e.message : "invalid file"}`,
                );
              }
            })();
          };
          input.click();
        }),
    )
    .addButton((button) =>
      button
        .setIcon("download")
        .setDisabled(Boolean(plugin.isStagedArrivalReadOnly))
        .setButtonText("Export feed bundle")
        .onClick(() => {
          if (plugin.isStagedArrivalReadOnly) return;
          void plugin.exportFeedBundle();
        }),
    )
    .addButton((button) =>
      button
        .setIcon("copy")
        .setDisabled(Boolean(plugin.isStagedArrivalReadOnly))
        .setTooltip("Copy feed bundle to clipboard")
        .onClick(() => {
          if (plugin.isStagedArrivalReadOnly) return;
          void plugin.copyFeedBundleToClipboard();
        }),
    );
}

function renderSettingsBundleSection(
  containerEl: HTMLElement,
  plugin: ImportExportSettingsPlugin,
): void {
  // ── Settings bundle ───────────────────────────────────────────────────────
  const settingsBundleSection = createSettingsGroup(containerEl);
  new Setting(settingsBundleSection)
    .setName("App preferences")
    .setDesc(
      "Import or export app preferences, including storage settings — no feeds, folders, tags, or articles. Exports as rss-dashboard-settings-bundle.json",
    )
    .setHeading();

  const settingsBundleActions = new Setting(settingsBundleSection);
  settingsBundleActions.settingEl.addClass(
    "rss-dashboard-import-export-actions",
  );
  settingsBundleActions
    .addButton((button) =>
      button
        .setIcon("upload")
        .setDisabled(Boolean(plugin.isStorageWriteBlocked))
        .setButtonText("Import settings bundle")
        .onClick(() => {
          if (plugin.isStorageWriteBlocked) return;
          const input = activeDocument.body.createEl("input", {
            attr: { type: "file", accept: ".json,.backup,application/json" },
          });
          input.onchange = () => {
            void (async () => {
              const file = input.files?.[0];
              if (!file || plugin.isStorageWriteBlocked) return;
              try {
                const result = await plugin.importSettingsBundleFromFile(file);
                if (result !== "committed") return;
                new ImportSuccessModal(
                  plugin.app,
                  "Settings bundle imported successfully!",
                ).open();
              } catch (e) {
                new Notice(
                  `Settings bundle import failed: ${e instanceof Error ? e.message : "invalid file"}`,
                );
              }
            })();
          };
          input.click();
        }),
    )
    .addButton((button) =>
      button
        .setIcon("download")
        .setDisabled(Boolean(plugin.isStagedArrivalReadOnly))
        .setButtonText("Export settings bundle")
        .onClick(() => {
          if (plugin.isStagedArrivalReadOnly) return;
          void plugin.exportSettingsBundle();
        }),
    )
    .addButton((button) =>
      button
        .setIcon("copy")
        .setDisabled(Boolean(plugin.isStagedArrivalReadOnly))
        .setTooltip("Copy settings bundle to clipboard")
        .onClick(() => {
          if (plugin.isStagedArrivalReadOnly) return;
          void plugin.copySettingsBundleToClipboard();
        }),
    );
}

function renderUserPreferencesSection(
  containerEl: HTMLElement,
  plugin: ImportExportSettingsPlugin,
): void {
  // ── rss-dashboard-user-preferences.json ──────────────────────────────────────────────────
  const userSettingsSection = createSettingsGroup(containerEl);
  new Setting(userSettingsSection)
    .setName("User preferences file")
    .setDesc(
      "Import or export plugin preferences. Exports as rss-dashboard-user-preferences.json",
    )
    .setHeading();

  const userSettingsActions = new Setting(userSettingsSection);
  userSettingsActions.settingEl.addClass("rss-dashboard-import-export-actions");
  userSettingsActions
    .addButton((button) =>
      button
        .setIcon("upload")
        .setDisabled(Boolean(plugin.isStorageWriteBlocked))
        .setButtonText("Import user preferences")
        .onClick(() => {
          if (plugin.isStorageWriteBlocked) return;
          const input = activeDocument.body.createEl("input", {
            attr: { type: "file", accept: ".json,.backup,application/json" },
          });
          input.onchange = () => {
            void (async () => {
              const file = input.files?.[0];
              if (!file || plugin.isStorageWriteBlocked) return;
              try {
                const result =
                  await plugin.importUserSettingsJsonFromFile(file);
                if (result !== "committed") return;
                new ImportSuccessModal(
                  plugin.app,
                  "User preferences imported successfully!",
                ).open();
              } catch (e) {
                new Notice(
                  `Import failed: ${e instanceof Error ? e.message : "invalid file"}`,
                );
              }
            })();
          };
          input.click();
        }),
    )
    .addButton((button) =>
      button
        .setIcon("download")
        .setDisabled(Boolean(plugin.isStagedArrivalReadOnly))
        .setButtonText("Export user preferences")
        .onClick(() => {
          if (plugin.isStagedArrivalReadOnly) return;
          void plugin.exportUserSettingsJson();
        }),
    )
    .addButton((button) =>
      button
        .setIcon("copy")
        .setDisabled(Boolean(plugin.isStagedArrivalReadOnly))
        .setTooltip("Copy user preferences to clipboard")
        .onClick(() => {
          if (plugin.isStagedArrivalReadOnly) return;
          void plugin.copyUserSettingsJsonToClipboard();
        }),
    );
}

function renderOpmlSection(
  containerEl: HTMLElement,
  plugin: ImportExportSettingsPlugin & ImportModalPlugin,
): void {
  // ── OPML ──────────────────────────────────────────────────────────────────
  const opmlSection = createSettingsGroup(containerEl);
  new Setting(opmlSection)
    .setName("OPML")
    .setDesc(
      "Import or export an OPML subscription list containing your configured feed addresses. Import offers update, which adds new feeds, and replace, which replaces all feeds and folders with the file's.",
    )
    .setHeading();

  const opmlActionsSetting = new Setting(opmlSection);
  opmlActionsSetting.settingEl.addClass("rss-dashboard-import-export-actions");
  opmlActionsSetting
    .addButton((button) =>
      button
        .setIcon("upload")
        .setDisabled(Boolean(plugin.isStorageWriteBlocked))
        .setButtonText("Import OPML/XML")
        .onClick(() => {
          if (plugin.isStorageWriteBlocked) return;
          new ImportOpmlModal(plugin.app, plugin).open();
        }),
    )
    .addButton((button) =>
      button
        .setIcon("download")
        .setDisabled(Boolean(plugin.isStagedArrivalReadOnly))
        .setButtonText("Export OPML")
        .onClick(() => {
          if (plugin.isStagedArrivalReadOnly) return;
          plugin.exportOpml();
        }),
    )
    .addButton((button) =>
      button
        .setIcon("copy")
        .setDisabled(Boolean(plugin.isStagedArrivalReadOnly))
        .setTooltip("Copy feeds.opml to clipboard")
        .onClick(() => {
          if (plugin.isStagedArrivalReadOnly) return;
          void plugin.copyOpmlToClipboard();
        }),
    );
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

function renderAutoBackupSection(
  containerEl: HTMLElement,
  plugin: ImportExportSettingsPlugin,
): void {
  // ── Auto Backups ──────────────────────────────────────────────────────────
  const backupSection = createSettingsGroup(containerEl);
  new Setting(backupSection)
    .setName("Automatic backups")
    .setDesc(
      "Automatic backup copies of your data files. A backup is written on the first meaningful change in each session, again when the plugin unloads only if later changes made it stale, and before a storage migration to v2.",
    )
    .setHeading();

  new Setting(backupSection)
    .setName("Back up data.json")
    .setDesc(
      "Saves a copy to data.json.backup beside data.json: in the plugin folder, or in the metadata folder when a metadata location is set.",
    )
    .addToggle((toggle) =>
      toggle
        .setValue(plugin.settings.autoBackup.backupDataJson)
        .onChange(async (value) => {
          plugin.settings.autoBackup.backupDataJson = value;
          await plugin.saveSettings();
        }),
    );

  new Setting(backupSection)
    .setName("Back up feeds (feeds.opml)")
    .setDesc("Saves a copy to feeds.opml.backup in the plugin folder.")
    .addToggle((toggle) =>
      toggle
        .setValue(plugin.settings.autoBackup.backupOpml)
        .onChange(async (value) => {
          plugin.settings.autoBackup.backupOpml = value;
          await plugin.saveSettings();
        }),
    );

  const userPrefsBackupSetting = new Setting(backupSection)
    .setName("Back up user preferences")
    .addToggle((toggle) =>
      toggle
        .setValue(plugin.settings.autoBackup.backupUserdata)
        .onChange(async (value) => {
          plugin.settings.autoBackup.backupUserdata = value;
          await plugin.saveSettings();
        }),
    );
  // The file name is set on descEl directly: it is the name of the file the
  // plugin writes, and sentence case would capitalize the "rss" in it.
  userPrefsBackupSetting.descEl.createSpan({
    text: "Saves a copy to rss-dashboard-user-preferences.json.backup in the plugin folder.",
  });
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
  includeAutomaticBackups = true,
): void {
  renderLegacyDataSection(containerEl, plugin);
  renderPortableBundleSection(containerEl, plugin);
  renderFeedBundleSection(containerEl, plugin);
  renderSettingsBundleSection(containerEl, plugin);
  renderUserPreferencesSection(containerEl, plugin);
  renderOpmlSection(containerEl, plugin);
  renderStarredSection(containerEl, plugin);
  if (includeAutomaticBackups) renderAutoBackupSection(containerEl, plugin);
  renderFactoryResetSection(containerEl, plugin);
  for (const controls of containerEl.querySelectorAll<HTMLElement>(
    ".rss-dashboard-import-export-actions .setting-item-control",
  )) {
    const [, exportButton, copyButton] = Array.from(controls.children);
    if (!exportButton || !copyButton) continue;
    const pair = controls.createDiv({
      cls: "rss-dashboard-settings-export-pair",
    });
    pair.append(exportButton, copyButton);
  }
}
