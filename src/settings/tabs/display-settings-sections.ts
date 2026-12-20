/**
 * Display settings controls that are built imperatively: the legacy Reader
 * section and cache action, and the sliders used by the native Display page.
 */
import { Notice, Setting } from "obsidian";
import type { App } from "obsidian";
import { AccessibleModal } from "../../utils/accessible-modal";
import {
  ARTICLE_TITLE_SCALE_MAX,
  ARTICLE_TITLE_SCALE_MIN,
  ARTICLE_TITLE_SCALE_STEP,
  DEFAULT_SETTINGS,
  IMAGE_CACHE_LIMIT_MAX_MIB,
  IMAGE_CACHE_LIMIT_MIN_MIB,
} from "../../types/types";
import type { RssDashboardSettings } from "../../types/types";
import { addSettingsSlider } from "../settings-slider";
import { settingsUiCompatibility } from "../settings-ui-compat";

/** The slice of the plugin the Display tab sections read and call. */
export interface DisplaySectionsPlugin {
  app: App;
  settings: RssDashboardSettings;
  isStorageWriteBlocked?: boolean;
  saveSettings(): Promise<void>;
  setImageCachingEnabled(enabled: boolean): Promise<void>;
  setImageCacheLimit(value: number, unlimited: boolean): Promise<void>;
  clearImageCache(): Promise<{ cleared: number; failed: number }>;
  getImageCacheSizeBytes?(): number;
  onImageCacheChanged?(listener: () => void): () => void;
  versionStatusBar?: { setEnabled(enabled: boolean): Promise<void> } | null;
  getActiveDashboardView(): Promise<{
    leaf: import("obsidian").WorkspaceLeaf;
    render(): void;
    refreshCardPressAnimation?(): void;
  } | null>;
}

class ClearImageCacheConfirmModal extends AccessibleModal {
  private confirmed = false;
  private resolvePromise: ((value: boolean) => void) | null = null;

  onOpen(): void {
    this.contentEl.empty();
    this.contentEl.createEl("h2", { text: "Clear image cache?" });
    this.contentEl.createEl("p", {
      text: "This removes only cached dashboard preview images. Feed data, settings, and saved articles are unchanged.",
    });
    new Setting(this.contentEl)
      .addButton((button) =>
        button.setButtonText("Cancel").onClick(() => this.close()),
      )
      .addButton((button) => {
        button.setButtonText("Clear image cache");
        settingsUiCompatibility.markDestructive(button);
        button.onClick(() => {
          this.confirmed = true;
          this.close();
        });
      });
  }

  onClose(): void {
    this.contentEl.empty();
    this.resolvePromise?.(this.confirmed);
  }

  waitForClose(): Promise<boolean> {
    return new Promise((resolve) => {
      this.resolvePromise = resolve;
    });
  }
}

function formatByteSize(bytes: number): string {
  if (bytes < 1_024) return `${bytes} B`;
  if (bytes < 1_024 * 1_024) return `${(bytes / 1_024).toFixed(1)} KB`;
  return `${(bytes / (1_024 * 1_024)).toFixed(1)} MB`;
}

export function addImageCacheLimitSlider(
  setting: Setting,
  plugin: DisplaySectionsPlugin,
  disabled: boolean,
): void {
  addSettingsSlider(setting, {
    value: plugin.settings.display.imageCacheLimitMiB,
    defaultValue: DEFAULT_SETTINGS.display.imageCacheLimitMiB,
    min: IMAGE_CACHE_LIMIT_MIN_MIB,
    max: IMAGE_CACHE_LIMIT_MAX_MIB,
    exactInput: {
      getSavedValue: () => plugin.settings.display.imageCacheLimitMiB,
    },
    disabled,
    format: (value) => `${value} MiB`,
    // Storage can become blocked while the row is on screen.
    apply: async (value) => {
      if (plugin.isStorageWriteBlocked) return;
      await plugin.setImageCacheLimit(value, false);
    },
  });
}

export function renderClearImageCacheSetting(
  containerEl: HTMLElement,
  plugin: DisplaySectionsPlugin,
  onRefresh: () => void,
): () => void {
  const clearImageCacheSetting = new Setting(containerEl)
    .setName("Clear image cache")
    .setDesc(
      `Cached image storage: ${formatByteSize(plugin.getImageCacheSizeBytes?.() ?? 0)}.`,
    );
  const cacheSizeDescriptionEl = clearImageCacheSetting.descEl;
  const settingsWindow = containerEl.ownerDocument.defaultView;
  let cacheSizeUpdateTimer: number | null = null;
  const refreshCacheSize = (): void => {
    if (!settingsWindow || cacheSizeUpdateTimer !== null) return;
    cacheSizeUpdateTimer = settingsWindow.setTimeout(() => {
      cacheSizeUpdateTimer = null;
      cacheSizeDescriptionEl.setText(
        `Cached image storage: ${formatByteSize(plugin.getImageCacheSizeBytes?.() ?? 0)}.`,
      );
    }, 250);
  };
  const unregisterImageCacheChange =
    plugin.onImageCacheChanged?.(refreshCacheSize) ?? (() => {});

  clearImageCacheSetting.addButton((button) =>
    button.setButtonText("Clear image cache").onClick(async () => {
      const modal = new ClearImageCacheConfirmModal(plugin.app);
      const confirmation = modal.waitForClose();
      modal.open();
      if (!(await confirmation)) return;

      const result = await plugin.clearImageCache();
      new Notice(
        result.failed === 0
          ? "Image cache cleared."
          : `Cleared ${result.cleared} cached images; ${result.failed} could not be removed.`,
      );
      onRefresh();
    }),
  );

  return () => {
    unregisterImageCacheChange();
    if (settingsWindow && cacheSizeUpdateTimer !== null) {
      settingsWindow.clearTimeout(cacheSizeUpdateTimer);
    }
  };
}

function renderDashboardSlider(
  setting: Setting,
  plugin: DisplaySectionsPlugin,
  key: "cardColumnsPerRow" | "cardSpacing" | "articleTitleScale",
  options: Pick<
    Parameters<typeof addSettingsSlider>[1],
    "min" | "max" | "step" | "format" | "exactInput" | "disabled"
  >,
): void {
  const defaultValue = DEFAULT_SETTINGS.display[key];
  addSettingsSlider(setting, {
    value: plugin.settings.display[key] ?? defaultValue,
    defaultValue,
    ...options,
    apply: async (value) => {
      if (plugin.isStorageWriteBlocked) return;
      plugin.settings.display[key] = value;
      await plugin.saveSettings();
      const view = await plugin.getActiveDashboardView();
      if (view) {
        await plugin.app.workspace.revealLeaf(view.leaf);
        view.render();
      }
    },
  });
}

export function addCardsPerRowSlider(
  setting: Setting,
  plugin: DisplaySectionsPlugin,
  disabled: boolean,
): void {
  renderDashboardSlider(setting, plugin, "cardColumnsPerRow", {
    min: 0,
    max: 6,
    format: (value) =>
      value === 0 ? "Auto" : `${value} ${value === 1 ? "column" : "columns"}`,
    exactInput: "clamp",
    disabled,
  });
}

export function addCardSpacingSlider(
  setting: Setting,
  plugin: DisplaySectionsPlugin,
  disabled: boolean,
): void {
  renderDashboardSlider(setting, plugin, "cardSpacing", {
    min: 0,
    max: 40,
    format: (value) => `${value}px`,
    exactInput: "clamp",
    disabled,
  });
}

export function addArticleTitleSizeSlider(
  setting: Setting,
  plugin: DisplaySectionsPlugin,
  disabled: boolean,
): void {
  renderDashboardSlider(setting, plugin, "articleTitleScale", {
    min: ARTICLE_TITLE_SCALE_MIN,
    max: ARTICLE_TITLE_SCALE_MAX,
    step: ARTICLE_TITLE_SCALE_STEP,
    format: (value) => `${value}%`,
    disabled,
  });
}

export function renderReaderSettings(
  containerEl: HTMLElement,
  plugin: DisplaySectionsPlugin,
  onRefresh: () => void,
  targetSection: string | undefined,
  persistReaderFormat: () => Promise<void>,
): void {
  // ── Reader ───────────────────────────────────────────────────────────────
  const readerHeading = new Setting(containerEl).setName("Reader").setHeading();
  readerHeading.settingEl.dataset.rssSettingsSection = "reader";
  if (targetSection === "Reader") {
    window.setTimeout(() => {
      readerHeading.settingEl.scrollIntoView({
        block: "center",
        behavior: "auto",
      });
    }, 0);
  }

  new Setting(containerEl)
    .setName("Show fetched content first")
    .setDesc(
      "Open articles on the fetched page instead of the RSS content once it loads. An article you have already started reading stays on the RSS content. A feed can override this in its feed options.",
    )
    .addToggle((toggle) =>
      toggle
        .setValue(plugin.settings.display.showFetchedContentFirst)
        .onChange(async (value) => {
          plugin.settings.display.showFetchedContentFirst = value;
          await plugin.saveSettings();
        }),
    );

  new Setting(containerEl)
    .setName("Font size")
    .setDesc("Choose the reader body font size preset")
    .addDropdown((dropdown) =>
      dropdown
        .addOption("80", "80%")
        .addOption("90", "90%")
        .addOption("100", "100%")
        .addOption("110", "110%")
        .addOption("120", "120%")
        .addOption("130", "130%")
        .addOption("150", "150%")
        .addOption("175", "175%")
        .addOption("200", "200%")
        .setValue(String(plugin.settings.readerFormat.fontScalePct))
        .onChange(async (value: string) => {
          plugin.settings.readerFormat.fontScalePct = Number.parseInt(
            value,
            10,
          );
          await persistReaderFormat();
        }),
    );

  new Setting(containerEl)
    .setName("Line height")
    .setDesc("Choose the reader line height preset")
    .addDropdown((dropdown) =>
      dropdown
        .addOption("100", "100%")
        .addOption("110", "110%")
        .addOption("120", "120%")
        .addOption("130", "130%")
        .addOption("140", "140%")
        .addOption("150", "150%")
        .addOption("160", "160%")
        .addOption("180", "180%")
        .addOption("200", "200%")
        .setValue(String(plugin.settings.readerFormat.lineHeightPct))
        .onChange(async (value: string) => {
          plugin.settings.readerFormat.lineHeightPct = Number.parseInt(
            value,
            10,
          );
          await persistReaderFormat();
        }),
    );

  new Setting(containerEl)
    .setName("Font")
    .setDesc("Choose the reader font family")
    .addDropdown((dropdown) =>
      dropdown
        .addOption("default", "Theme default")
        .addOption("serif", "Serif")
        .addOption("sans", "Sans")
        .addOption("mono", "Mono")
        .setValue(plugin.settings.readerFormat.fontFamily)
        .onChange(async (value: string) => {
          plugin.settings.readerFormat.fontFamily = value as
            "default" | "serif" | "sans" | "mono";
          await persistReaderFormat();
        }),
    );

  new Setting(containerEl)
    .setName("Alignment")
    .setDesc("Choose how reader paragraphs align")
    .addDropdown((dropdown) =>
      dropdown
        .addOption("justify", "Justify")
        .addOption("left", "Left")
        .setValue(plugin.settings.readerFormat.textAlign)
        .onChange(async (value: string) => {
          plugin.settings.readerFormat.textAlign = value as "justify" | "left";
          await persistReaderFormat();
        }),
    );

  new Setting(containerEl)
    .setName("Paragraph spacing")
    .setDesc("Choose the spacing between reader paragraphs")
    .addDropdown((dropdown) =>
      dropdown
        .addOption("default", "Theme default")
        .addOption("tight", "Tight")
        .addOption("normal", "Normal")
        .addOption("loose", "Loose")
        .setValue(plugin.settings.readerFormat.paragraphSpacing)
        .onChange(async (value: string) => {
          plugin.settings.readerFormat.paragraphSpacing = value as
            "default" | "tight" | "normal" | "loose";
          await persistReaderFormat();
        }),
    );

  new Setting(containerEl)
    .setName("Reset reader format")
    .setDesc("Restore the reader format defaults")
    .addButton((btn) =>
      btn.setButtonText("Reset").onClick(() => {
        void (async () => {
          plugin.settings.readerFormat = { ...DEFAULT_SETTINGS.readerFormat };
          await persistReaderFormat();
          onRefresh();
        })();
      }),
    );
}
