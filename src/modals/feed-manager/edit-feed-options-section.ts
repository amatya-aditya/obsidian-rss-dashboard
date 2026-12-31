import { Notice, Setting } from "obsidian";
import type { App } from "obsidian";
import type { AutoQueueSettings, Feed, SavedTemplate } from "../../types/types";
import type { EditFeedPlugin } from "./edit-feed-plugin";
import {
  renderAutoDeleteSetting,
  renderExcludeFromRefreshSetting,
  renderArticleContentFirstSetting,
  renderFeedEncodingSetting,
  renderMaxItemsSetting,
  renderScanIntervalSetting,
} from "./add-feed-options-section";
import type { AddFeedOptionsState } from "./add-feed-options-section";
import { addSettingHelp, renderSettingGroup } from "./feed-window";
import { copyTextToClipboard } from "../../utils/export-utils";
import { createIconButton } from "../../utils/icon-button";
import { ConfirmTemplateReplacementModal } from "../../settings/modals/settings-modals";
import { normalizeFeedRefreshTimeoutSeconds } from "../../utils/refresh-timeout";

const PER_FEED_HIGHLIGHT_DURATION_MS = 3000;

/**
 * What the Options tab reads from the modal: the shared option state plus the
 * plugin, the edited feed, and which section to open or highlight.
 */
export interface EditFeedOptionsHost extends AddFeedOptionsState {
  app: App;
  plugin: EditFeedPlugin;
  feed: Feed;
  getAutoQueuePosition(): AutoQueueSettings["position"] | undefined;
  setAutoQueuePosition(value: AutoQueueSettings["position"] | undefined): void;
  getRefreshTimeoutSeconds(): number | undefined;
  setRefreshTimeoutSeconds(value: number | undefined): void;
  readonly options?: {
    expandSection?: "per-feed" | "rules";
    highlightSection?: "per-feed" | "rules";
  };
}

function highlightElement(el: HTMLElement, className: string): void {
  el.addClass(className);
  window.setTimeout(() => {
    el.removeClass(className);
  }, PER_FEED_HIGHLIGHT_DURATION_MS);
}

export function renderEditFeedOptionsSection(
  panel: HTMLElement,
  host: EditFeedOptionsHost,
): void {
  if (host.options?.highlightSection === "per-feed") {
    highlightElement(panel, "rss-per-feed-controls-highlight");
  }

  const refresh = renderSettingGroup(panel, "Refresh");
  renderScanIntervalSetting(refresh, host);
  renderFeedRefreshTimeoutSetting(refresh, host);
  renderExcludeFromRefreshSetting(refresh, host);

  const articles = renderSettingGroup(panel, "Articles");
  renderPerFeedLimitSettings(articles, host);
  renderArticleContentFirstSetting(articles, host);
  renderEditArticleTemplateSetting(articles, host);

  const advanced = renderSettingGroup(panel, "Advanced");
  renderFeedEncodingSetting(advanced, host);
  renderLocalStorageAddressSetting(advanced, host);
}

export function renderAutoQueueSetting(
  containerEl: HTMLElement,
  host: EditFeedOptionsHost,
): void {
  const setting = new Setting(containerEl)
    .setName("Auto-add to queue")
    .setDesc(
      "After a refresh, add new episodes and videos to the queue. Only takes those published after you turn this on.",
    )
    .addDropdown((dropdown) => {
      dropdown
        .addOption("", "Off")
        .addOption("end", "Add to the end")
        .addOption("next", "Play next")
        .setValue(host.getAutoQueuePosition() ?? "")
        .onChange((value) => {
          host.setAutoQueuePosition(
            value === "end" || value === "next" ? value : undefined,
          );
        });
    });
  addSettingHelp(setting);
}

function renderFeedRefreshTimeoutSetting(
  containerEl: HTMLElement,
  host: EditFeedOptionsHost,
): void {
  const setting = new Setting(containerEl)
    .setName("Timeout")
    .setDesc(
      "How long to wait for this feed. Use the global timeout, or set a limit in seconds. Use 0 for no deadline; allowed values are 0 or 5 to 120.",
    )
    .setClass("rss-feed-refresh-timeout-setting");
  addSettingHelp(setting);
  let input: HTMLInputElement | null = null;
  const storedValue = host.getRefreshTimeoutSeconds();
  const normalizedGlobalTimeout = normalizeFeedRefreshTimeoutSeconds(
    host.plugin.settings.feedRefreshTimeoutSeconds,
  );
  const defaultTimeout = normalizedGlobalTimeout ?? 30;
  setting.addDropdown((dropdown) => {
    dropdown
      .addOption("", "Use global timeout")
      .addOption("custom", "Custom timeout")
      .setValue(storedValue === undefined ? "" : "custom")
      .onChange((value) => {
        const isCustom = value === "custom";
        if (!input) {
          const timeoutInput = setting.controlEl.createEl("input", {
            type: "number",
            cls: "rss-custom-input",
          });
          input = timeoutInput;
          timeoutInput.min = "0";
          timeoutInput.max = "120";
          timeoutInput.step = "1";
          timeoutInput.value = String(storedValue ?? defaultTimeout);
          timeoutInput.addEventListener("change", () => {
            if (timeoutInput.value.trim() === "") {
              timeoutInput.value = String(
                host.getRefreshTimeoutSeconds() ?? defaultTimeout,
              );
              return;
            }
            const normalized = normalizeFeedRefreshTimeoutSeconds(
              Number(timeoutInput.value),
            );
            if (normalized === undefined) {
              timeoutInput.value = String(
                host.getRefreshTimeoutSeconds() ?? defaultTimeout,
              );
              return;
            }
            host.setRefreshTimeoutSeconds(normalized);
          });
        }
        const activeInput = input;
        if (!activeInput) return;
        if (isCustom) {
          activeInput.removeClass("hidden");
          activeInput.addClass("visible");
          if (host.getRefreshTimeoutSeconds() === undefined) {
            activeInput.value = String(defaultTimeout);
            host.setRefreshTimeoutSeconds(defaultTimeout);
          }
        } else {
          activeInput.removeClass("visible");
          activeInput.addClass("hidden");
          host.setRefreshTimeoutSeconds(undefined);
        }
      });
  });
  if (storedValue !== undefined) {
    const timeoutInput = setting.controlEl.createEl("input", {
      type: "number",
      cls: "rss-custom-input visible",
    });
    input = timeoutInput;
    timeoutInput.min = "0";
    timeoutInput.max = "120";
    timeoutInput.step = "1";
    timeoutInput.value = String(storedValue);
    timeoutInput.addEventListener("change", () => {
      if (timeoutInput.value.trim() === "") {
        timeoutInput.value = String(
          host.getRefreshTimeoutSeconds() ?? defaultTimeout,
        );
        return;
      }
      const normalized = normalizeFeedRefreshTimeoutSeconds(
        Number(timeoutInput.value),
      );
      if (normalized === undefined) {
        timeoutInput.value = String(
          host.getRefreshTimeoutSeconds() ?? defaultTimeout,
        );
        return;
      }
      host.setRefreshTimeoutSeconds(normalized);
    });
  }
}

function renderLocalStorageAddressSetting(
  perFeedControlsBody: HTMLElement,
  host: EditFeedOptionsHost,
): void {
  const localStorageAddressResult = host.plugin.getFeedLocalStorageAddress?.(
    host.feed,
  ) ?? {
    mode: host.plugin.settings.storageMode,
    address: "data.json",
  };
  const hasResolvedLocalAddress = localStorageAddressResult.address.length > 0;
  const storageDescription = "Shows where this feed is stored.";
  const feedIdText = host.feed.feedId?.trim()
    ? host.feed.feedId
    : "Not assigned";
  const storageStatusText =
    localStorageAddressResult.mode !== "legacy-json"
      ? hasResolvedLocalAddress
        ? "Stored in shard storage"
        : "Shard storage selected (address unavailable)"
      : "Stored in legacy data.json";

  const localAddressSetting = new Setting(perFeedControlsBody)
    .setName("Storage address")
    .setDesc(storageDescription);
  addSettingHelp(localAddressSetting);
  const localAddressRow = localAddressSetting.controlEl.createDiv({
    cls: "rss-edit-feed-storage-address-row",
  });
  const localAddressTextGroup = localAddressRow.createDiv({
    cls: "rss-edit-feed-storage-address-text",
  });
  localAddressTextGroup.createDiv({
    cls: "rss-edit-feed-storage-status",
    text: storageStatusText,
  });
  localAddressTextGroup.createDiv({
    cls: "rss-edit-feed-storage-feed-id",
    text: `Feed ID: ${feedIdText}`,
  });

  const copyStorageAddressButton = createIconButton({
    parent: localAddressRow,
    cls: "clickable-icon rss-edit-feed-storage-copy-button",
    label: "Copy local storage address",
    icon: "copy",
  });

  const copyLocalAddress = () => {
    if (!hasResolvedLocalAddress) {
      new Notice("Storage address unavailable for this feed.");
      return;
    }

    void (async () => {
      const result = await copyTextToClipboard(
        localStorageAddressResult.address,
      );
      if (result === "copied") {
        new Notice("Copied local storage address.");
        return;
      }

      new Notice("Failed to copy local storage address.");
    })();
  };

  copyStorageAddressButton.addEventListener("click", copyLocalAddress);
}

function renderPerFeedLimitSettings(
  perFeedControlsBody: HTMLElement,
  host: EditFeedOptionsHost,
): void {
  const autoDeleteSetting = renderAutoDeleteSetting(perFeedControlsBody, host);

  if (host.options?.highlightSection === "per-feed") {
    highlightElement(
      autoDeleteSetting.settingEl,
      "rss-per-feed-auto-delete-highlight",
    );
    window.requestAnimationFrame(() => {
      autoDeleteSetting.settingEl.scrollIntoView({ block: "nearest" });
    });
  }

  renderMaxItemsSetting(perFeedControlsBody, host);
}

function renderEditArticleTemplateSetting(
  perFeedControlsBody: HTMLElement,
  host: EditFeedOptionsHost,
): void {
  // Template selection
  const savedTemplates =
    host.plugin.settings.articleSaving.savedTemplates || [];

  const setting = new Setting(perFeedControlsBody)
    .setName("Template")
    .setDesc(
      "This feed's template takes precedence over the global default. Replacing an existing assignment requires confirmation.",
    )
    .addDropdown((dropdown) => {
      dropdown.addOption("", "Use global default template");
      savedTemplates.forEach((template: SavedTemplate) => {
        dropdown.addOption(template.id, template.name);
      });
      dropdown.setValue(host.getCustomTemplate());
      dropdown.onChange((value) => {
        const currentId = host.getCustomTemplate();
        if (currentId && value && currentId !== value) {
          const templates =
            host.plugin.settings.articleSaving.savedTemplates || [];
          const current = templates.find(
            (template) => template.id === currentId,
          );
          const next = templates.find((template) => template.id === value);
          const confirm = new ConfirmTemplateReplacementModal(
            host.app,
            host.feed.title,
            current?.name || "Current template",
            next?.name || "Selected template",
          );
          confirm.open();
          void confirm.waitForClose().then((accepted) => {
            if (accepted) host.setCustomTemplate(value);
            else dropdown.setValue(currentId);
          });
          return;
        }
        host.setCustomTemplate(value);
      });
    });
  addSettingHelp(setting);
}
