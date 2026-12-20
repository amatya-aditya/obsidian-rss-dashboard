/**
 * Display settings controls that are built imperatively: the cache action and
 * the sliders used by the native Display page.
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

/** The slice of the plugin the Display page controls read and call. */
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

export function describeImageCacheSize(plugin: DisplaySectionsPlugin): string {
  return `Cached image storage: ${formatByteSize(plugin.getImageCacheSizeBytes?.() ?? 0)}.`;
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

/** Returns a disposer for the cache-size listener. */
export function addClearImageCacheButton(
  setting: Setting,
  plugin: DisplaySectionsPlugin,
  onRefresh: () => void,
): () => void {
  setting.setDesc(describeImageCacheSize(plugin));
  const settingsWindow = setting.settingEl.ownerDocument.defaultView;
  let cacheSizeUpdateTimer: number | null = null;
  const refreshCacheSize = (): void => {
    if (!settingsWindow || cacheSizeUpdateTimer !== null) return;
    cacheSizeUpdateTimer = settingsWindow.setTimeout(() => {
      cacheSizeUpdateTimer = null;
      setting.descEl.setText(describeImageCacheSize(plugin));
    }, 250);
  };
  const unregisterImageCacheChange =
    plugin.onImageCacheChanged?.(refreshCacheSize) ?? (() => {});

  setting.addButton((button) =>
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
