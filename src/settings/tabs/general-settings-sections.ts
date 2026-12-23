/** Row mounts and helpers for the native General settings page. */
import { Notice } from "obsidian";
import type { DropdownComponent, Setting } from "obsidian";
import { normalizeRefreshIntervalMinutes } from "../../utils/validation";
import {
  DEFAULT_FEED_REFRESH_TIMEOUT_SECONDS,
  normalizeFeedRefreshTimeoutSeconds,
} from "../../utils/refresh-timeout";
import {
  ApplyMaxItemsToExistingFeedsModal,
  RetentionChangeConfirmModal,
  type RetentionChangeAction,
} from "../modals/settings-modals";
import { isPresetRefreshInterval } from "../../utils/refresh-intervals";
import {
  getPageSizeOptions,
  PAGE_SIZE_OPTIONS,
} from "../../utils/page-size-options";
import { refuseWhileBlocked, type SettingsWriteState } from "../setting-rows";
import type { GeneralSettingsPlugin } from "./general-settings-plugin";

/** The plugin surface the General page uses, plus its write state. */
export type GeneralPagePlugin = GeneralSettingsPlugin & SettingsWriteState;

// ── Pure preset helpers (exported for testing) ───────────────────────────────

export const MAX_ITEMS_PRESETS = [0, 10, 25, 50, 100, 200, 500, 1000];
export const AUTO_DELETE_PRESETS = [0, 1, 3, 7, 14, 30, 60, 90, 180, 365];

export function isPresetMaxItems(value: number): boolean {
  return MAX_ITEMS_PRESETS.includes(value);
}

export function isPresetAutoDeleteDuration(value: number): boolean {
  return AUTO_DELETE_PRESETS.includes(value);
}

/** Brings the open dashboard in line with a changed view preference. */
export async function renderActiveDashboard(
  plugin: GeneralPagePlugin,
): Promise<void> {
  const view = await plugin.getActiveDashboardView();
  if (view) {
    await plugin.app.workspace.revealLeaf(view.leaf);
    view.render();
  }
}

// ── Results per page ─────────────────────────────────────────────────────────

/** Every page-size view holds the same value, or differs from an old version. */
export function pageSizesDiffer(plugin: GeneralPagePlugin): boolean {
  const { settings } = plugin;
  return (
    new Set([
      settings.allArticlesPageSize,
      settings.unreadArticlesPageSize,
      settings.readArticlesPageSize,
      settings.savedArticlesPageSize,
      settings.starredArticlesPageSize,
    ]).size > 1
  );
}

/** A custom row: the Mixed option has to come first, which a record cannot order. */
export function mountPageSize(
  setting: Setting,
  plugin: GeneralPagePlugin,
  disabled: boolean,
  refresh: () => void,
): void {
  setting.addDropdown((dropdown) => {
    const isMixed = pageSizesDiffer(plugin);
    if (isMixed) {
      dropdown.addOption("mixed", "Mixed (previous per-view values)");
    }
    for (const size of getPageSizeOptions(
      plugin.settings.allArticlesPageSize,
    )) {
      const label =
        size === 0
          ? "All"
          : PAGE_SIZE_OPTIONS.includes(
                size as (typeof PAGE_SIZE_OPTIONS)[number],
              )
            ? String(size)
            : `Current (${size})`;
      dropdown.addOption(String(size), label);
    }
    dropdown.setDisabled(disabled);
    dropdown.setValue(
      isMixed ? "mixed" : String(plugin.settings.allArticlesPageSize),
    );
    dropdown.onChange(async (value) => {
      if (refuseWhileBlocked(plugin, refresh)) return;
      if (value === "mixed") return;
      const size = Number(value);
      if (!Number.isFinite(size) || size < 0) return;

      const { settings } = plugin;
      settings.allArticlesPageSize = size;
      settings.unreadArticlesPageSize = size;
      settings.readArticlesPageSize = size;
      settings.savedArticlesPageSize = size;
      settings.starredArticlesPageSize = size;
      await plugin.saveSettings();
      await renderActiveDashboard(plugin);
    });
  });
}

// ── Preset dropdown with a custom number input ───────────────────────────────

interface PresetControls {
  dropdown: DropdownComponent;
  /** Shows the stored number in the dropdown and the custom input. */
  syncFromCurrent(): void;
  setInputValue(value: string): void;
}

interface PresetWithCustom {
  options: [value: string, label: string][];
  current: () => number;
  isPreset: (value: number) => boolean;
  placeholder: string;
  min: string;
  disabled: boolean;
  /** Called with the chosen number; `from` says which control it came from. */
  commit: (value: number, controls: PresetControls) => void;
}

/** Mounts a preset dropdown whose "Custom..." option reveals a number input. */
function mountPresetWithCustom(
  setting: Setting,
  options: PresetWithCustom,
): void {
  let customInput: HTMLInputElement | null = null;
  const currentText = () =>
    options.current() > 0 ? options.current().toString() : "";

  setting.addDropdown((dropdown) => {
    for (const [value, label] of options.options) {
      dropdown.addOption(value, label);
    }
    dropdown.addOption("custom", "Custom...");
    dropdown.setDisabled(options.disabled);
    const controls: PresetControls = {
      dropdown,
      syncFromCurrent: () => {
        dropdown.setValue(
          options.isPreset(options.current())
            ? options.current().toString()
            : "custom",
        );
        if (customInput) customInput.value = currentText();
      },
      setInputValue: (value) => {
        if (customInput) customInput.value = value;
      },
    };
    dropdown
      .setValue(
        options.isPreset(options.current())
          ? options.current().toString()
          : "custom",
      )
      .onChange((value) => {
        if (value === "custom") {
          if (!customInput) {
            customInput = setting.controlEl.createEl("input", {
              type: "number",
              placeholder: options.placeholder,
              cls: "rss-custom-input",
            });
            customInput.min = options.min;
            customInput.value = currentText();
            customInput.disabled = options.disabled;
            customInput.addEventListener("change", () => {
              const parsed = parseInt(customInput?.value || "", 10);
              options.commit(Number.isFinite(parsed) ? parsed : 0, controls);
            });
          }
          customInput.removeClass("hidden");
          customInput.addClass("visible");
          return;
        }
        customInput?.removeClass("visible");
        customInput?.addClass("hidden");
        options.commit(parseInt(value, 10) || 0, controls);
      });
  });
}

// ── Global feeds ─────────────────────────────────────────────────────────────

export function mountRefreshInterval(
  setting: Setting,
  plugin: GeneralPagePlugin,
  disabled: boolean,
  refresh: () => void,
): void {
  mountPresetWithCustom(setting, {
    options: [
      ["0", "Off"],
      ["5", "5 minutes"],
      ["10", "10 minutes"],
      ["15", "15 minutes"],
      ["30", "30 minutes"],
      ["60", "1 hour"],
      ["120", "2 hours"],
      ["240", "4 hours"],
      ["480", "8 hours"],
      ["720", "12 hours"],
      ["1440", "24 hours"],
    ],
    current: () => plugin.settings.refreshInterval,
    isPreset: isPresetRefreshInterval,
    placeholder: "Enter minutes",
    min: "0",
    disabled,
    commit: (value, controls) => {
      void (async () => {
        if (refuseWhileBlocked(plugin, refresh)) return;
        const minutes = normalizeRefreshIntervalMinutes(value);
        controls.setInputValue(minutes.toString());
        plugin.settings.refreshInterval = minutes;
        await plugin.saveSettings();
      })();
    },
  });
}

export function mountStartupDelay(
  setting: Setting,
  plugin: GeneralPagePlugin,
  disabled: boolean,
  refresh: () => void,
): void {
  setting.addText((text) => {
    text.inputEl.addClass("rss-dashboard-settings-number-input");
    text.setDisabled(disabled);
    text
      .setValue(String(plugin.settings.startupRefreshDelaySeconds))
      .onChange(async (value) => {
        if (refuseWhileBlocked(plugin, refresh)) return;
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 0) return;
        plugin.settings.startupRefreshDelaySeconds = Math.floor(parsed);
        await plugin.saveSettings();
      });
  });
}

export function mountFeedRefreshTimeout(
  setting: Setting,
  plugin: GeneralPagePlugin,
  disabled: boolean,
  refresh: () => void,
): void {
  setting.addText((text) => {
    let lastValidTimeout =
      plugin.settings.feedRefreshTimeoutSeconds ??
      DEFAULT_FEED_REFRESH_TIMEOUT_SECONDS;
    text.inputEl.type = "number";
    text.inputEl.min = "0";
    text.inputEl.max = "120";
    text.inputEl.step = "1";
    text.inputEl.addClass("rss-dashboard-settings-number-input");
    text.setDisabled(disabled);
    text.setValue(String(lastValidTimeout));

    const commit = async (): Promise<void> => {
      if (refuseWhileBlocked(plugin, refresh)) return;
      const value = text.inputEl.value.trim();
      const normalized = value
        ? normalizeFeedRefreshTimeoutSeconds(Number(value))
        : undefined;
      if (normalized === undefined) {
        text.setValue(String(lastValidTimeout));
        return;
      }
      if (normalized === lastValidTimeout) return;
      lastValidTimeout = normalized;
      plugin.settings.feedRefreshTimeoutSeconds = normalized;
      await plugin.saveSettings();
    };
    // Save on `change` (leaving the field or Enter), not on each keystroke:
    // deleting "60" passes through "6", which is valid on its own.
    text.inputEl.addEventListener("change", () => {
      void commit();
    });
  });
}

// ── Max items ────────────────────────────────────────────────────────────────

export function mountMaxItems(
  setting: Setting,
  plugin: GeneralPagePlugin,
  disabled: boolean,
  refresh: () => void,
): void {
  let maxItemsPromptTimer: number | null = null;
  let maxItemsPromptOpen = false;
  let pendingMaxItemsChange: { oldValue: number; newValue: number } | null =
    null;

  const queueMaxItemsApplyPrompt = (oldValue: number, newValue: number) => {
    pendingMaxItemsChange = { oldValue, newValue };
    if (maxItemsPromptOpen) return;
    if (maxItemsPromptTimer) {
      window.clearTimeout(maxItemsPromptTimer);
    }
    maxItemsPromptTimer = window.setTimeout(() => {
      maxItemsPromptTimer = null;
      if (maxItemsPromptOpen) return;
      const change = pendingMaxItemsChange;
      pendingMaxItemsChange = null;
      if (!change || change.newValue === change.oldValue) return;
      // The prompt can edit every feed, so it never opens while writes are blocked.
      if (plugin.isStorageWriteBlocked) return;

      maxItemsPromptOpen = true;
      void (async () => {
        const modal = new ApplyMaxItemsToExistingFeedsModal(plugin.app, {
          newLimit: change.newValue,
          increased: change.newValue > change.oldValue,
        });
        modal.open();
        const action = await modal.waitForClose();
        maxItemsPromptOpen = false;

        if (action === "cancel" || plugin.isStorageWriteBlocked) return;

        for (const feed of plugin.settings.feeds) {
          feed.maxItemsLimit = change.newValue;
        }

        await plugin.applyFeedLimitsToAllFeeds();

        if (action === "apply-refresh") {
          await plugin.refreshFeeds();
        } else if (change.newValue > change.oldValue) {
          new Notice(
            "Max item limit applied to all feeds. Refresh all feeds to fetch additional items.",
          );
        }
      })();
    }, 700);
  };

  const applyMaxItemsValue = (nextValue: number) => {
    void (async () => {
      if (refuseWhileBlocked(plugin, refresh)) return;
      const oldValue = plugin.settings.maxItems;
      if (oldValue === nextValue) return;

      plugin.settings.maxItems = nextValue;
      await plugin.saveSettings();
      const view = await plugin.getActiveDashboardView();
      if (view) {
        await plugin.app.workspace.revealLeaf(view.leaf);
        view.render();
      }

      queueMaxItemsApplyPrompt(oldValue, nextValue);
    })();
  };

  mountPresetWithCustom(setting, {
    options: [
      ["0", "Unlimited"],
      ["10", "10 items"],
      ["25", "25 items"],
      ["50", "50 items"],
      ["100", "100 items"],
      ["200", "200 items"],
      ["500", "500 items"],
      ["1000", "1000 items"],
    ],
    current: () => plugin.settings.maxItems,
    isPreset: isPresetMaxItems,
    placeholder: "Enter number",
    min: "1",
    disabled,
    commit: applyMaxItemsValue,
  });
}

// ── Mobile navigation ────────────────────────────────────────────────────────

/** Attaches or detaches the swipe listeners on the open views. */
export async function syncSwipeNavigation(
  plugin: GeneralPagePlugin,
  readerViewType: string,
): Promise<void> {
  (await plugin.getActiveDashboardView())?.render();
  for (const leaf of plugin.app.workspace.getLeavesOfType(readerViewType)) {
    (leaf.view as { syncSwipeNavigation?: () => void }).syncSwipeNavigation?.();
  }
}

// ── Data retention ───────────────────────────────────────────────────────────

/** Asks before a retention change that may delete articles; true to go ahead. */
export async function confirmRetentionChange(
  plugin: GeneralPagePlugin,
): Promise<RetentionChangeAction> {
  // The modal leads to deletions, so it never opens while writes are blocked.
  if (plugin.isStorageWriteBlocked) return "cancel";
  const modal = new RetentionChangeConfirmModal(plugin.app);
  const actionPromise = modal.waitForClose();
  modal.open();
  const action = await actionPromise;
  // Storage can become blocked while the modal is open.
  if (action === "cancel" || plugin.isStorageWriteBlocked) return "cancel";
  return action;
}

/** Applies a confirmed retention change: save it, then optionally trim now. */
export async function applyRetentionChange(
  plugin: GeneralPagePlugin,
  action: Exclude<RetentionChangeAction, "cancel">,
  applyChange: () => void,
): Promise<void> {
  applyChange();
  await plugin.saveSettings();
  if (action === "apply-now") {
    await plugin.applyFeedLimitsToAllFeeds();
  }
}

export type RetentionProtectionKey =
  "protectStarred" | "protectSaved" | "protectTagged" | "protectUnread";

/** Turning a protection off asks first, because the next trim may delete. */
export async function updateRetentionProtection(
  plugin: GeneralPagePlugin,
  key: RetentionProtectionKey,
  nextValue: boolean,
): Promise<void> {
  const previousValue = plugin.settings[key];
  if (previousValue === nextValue) return;

  const applyChange = () => {
    plugin.settings[key] = nextValue;
  };

  if (previousValue && !nextValue) {
    const action = await confirmRetentionChange(plugin);
    if (action === "cancel") return;
    await applyRetentionChange(plugin, action, applyChange);
    return;
  }

  applyChange();
  await plugin.saveSettings();
}

export function mountAutoDeleteDuration(
  setting: Setting,
  plugin: GeneralPagePlugin,
  disabled: boolean,
  refresh: () => void,
): void {
  const updateDefaultAutoDeleteDuration = (
    nextDuration: number,
    controls: PresetControls,
  ) => {
    void (async () => {
      if (refuseWhileBlocked(plugin, refresh)) return;
      const previousDuration = plugin.settings.defaultAutoDeleteDuration;
      if (previousDuration === nextDuration) return;

      const applyChange = () => {
        plugin.settings.defaultAutoDeleteDuration = nextDuration;
      };
      const isDestructive =
        nextDuration > 0 &&
        (previousDuration === 0 || nextDuration < previousDuration);

      if (isDestructive) {
        const action = await confirmRetentionChange(plugin);
        if (action === "cancel") {
          controls.syncFromCurrent();
          return;
        }
        await applyRetentionChange(plugin, action, applyChange);
        return;
      }

      applyChange();
      await plugin.saveSettings();
    })();
  };

  mountPresetWithCustom(setting, {
    options: [
      ["0", "Disabled"],
      ["1", "1 day"],
      ["3", "3 days"],
      ["7", "1 week"],
      ["14", "2 weeks"],
      ["30", "1 month"],
      ["60", "2 months"],
      ["90", "3 months"],
      ["180", "6 months"],
      ["365", "1 year"],
    ],
    current: () => plugin.settings.defaultAutoDeleteDuration,
    isPreset: isPresetAutoDeleteDuration,
    placeholder: "Enter days",
    min: "1",
    disabled,
    commit: updateDefaultAutoDeleteDuration,
  });
}
