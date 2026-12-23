/** Custom word-list and add-form rows for the native Highlights page. */
import { Notice, Setting, setTooltip } from "obsidian";
import { t } from "../../i18n";
import {
  HighlightWordEditModal,
  ConfirmDeleteModal,
} from "../modals/settings-modals";
import { settingsUiCompatibility } from "../settings-ui-compat";
import { addInputClearButton } from "../../utils/input-clear-button";
import type { HighlightWord as StoredHighlightWord } from "../../types/types";
import type { HighlightsSettingsPlugin } from "./highlights-settings-plugin";

// ── Types (inline to avoid circular deps) ────────────────────────────────────

interface HighlightWord {
  id: string;
  text: string;
  color: string;
  enabled: boolean;
  wholeWord: boolean;
  caseSensitive: boolean;
  createdAt: number;
}

interface HighlightsConfig {
  enabled: boolean;
  defaultColor: string;
  highlightInContent: boolean;
  highlightInTitles: boolean;
  highlightInSummaries: boolean;
  words: HighlightWord[];
}

interface HighlightViewRefreshers {
  refreshHighlightStatusBarOnly: () => Promise<void>;
  rerenderHighlightViews: () => Promise<void>;
}

// ── Pure helpers (exported for unit tests) ────────────────────────────────────

/**
 * Returns true if `text` already appears in `words`, optionally ignoring
 * the entry at `excludeIndex` (useful when editing an existing word).
 *
 * Comparison is case-sensitive (two different casings are allowed).
 */
export function isHighlightWordDuplicate(
  words: { text: string }[],
  text: string,
  excludeIndex?: number,
): boolean {
  return words.some((w, i) => i !== excludeIndex && w.text === text);
}

/**
 * Returns a fresh, default highlights configuration object.
 * Each call produces a new object — no shared references.
 */
export function buildDefaultHighlights(): HighlightsConfig {
  return {
    enabled: false,
    defaultColor: "#ffd700",
    highlightInContent: true,
    highlightInTitles: true,
    highlightInSummaries: true,
    words: [],
  };
}

/** Ensures plugin.settings.highlights is initialised. Returns the config. */
function ensureHighlights(plugin: HighlightsSettingsPlugin): HighlightsConfig {
  if (!plugin.settings.highlights) {
    plugin.settings.highlights = buildDefaultHighlights();
  }
  return plugin.settings.highlights as unknown as HighlightsConfig;
}

// ── Shared view-refresh helpers ───────────────────────────────────────────

export function createHighlightViewRefreshers(
  plugin: HighlightsSettingsPlugin,
): HighlightViewRefreshers {
  const refreshHighlightStatusBarOnly = async (): Promise<void> => {
    const dashboardView = await plugin.getActiveDashboardView();
    dashboardView?.refreshFilterStatusBarOnly();
  };

  const rerenderHighlightViews = async (): Promise<void> => {
    const dashboardView = await plugin.getActiveDashboardView();
    if (dashboardView) {
      await plugin.app.workspace.revealLeaf(dashboardView.leaf);
      dashboardView.render();
    }

    const readerView = await plugin.getActiveReaderView();
    if (readerView) {
      try {
        const viewState = readerView as unknown as {
          currentItem?: unknown;
          relatedItems?: unknown[];
          displayItem?: (
            item: unknown,
            relatedItems?: unknown[],
          ) => Promise<void>;
        };

        if (
          viewState.currentItem &&
          typeof viewState.displayItem === "function"
        ) {
          await viewState.displayItem(
            viewState.currentItem,
            viewState.relatedItems ?? [],
          );
        }
      } catch {
        // Best-effort refresh: avoid surfacing non-critical reader rerender errors.
      }
    }
  };

  return { refreshHighlightStatusBarOnly, rerenderHighlightViews };
}

// ── Existing words list ───────────────────────────────────────────────────

function editHighlightWord(
  plugin: HighlightsSettingsPlugin,
  word: StoredHighlightWord,
  index: number,
  onRefresh: () => void,
  { rerenderHighlightViews }: HighlightViewRefreshers,
): void {
  void (async () => {
    const modal = new HighlightWordEditModal(plugin.app, word.text);
    modal.open();
    const nextTextRaw = await modal.waitForClose();
    if (nextTextRaw === null || plugin.isStorageWriteBlocked) return;
    const nextText = nextTextRaw.trim();
    if (!nextText) {
      new Notice(t("Please enter a word to highlight"));
      return;
    }
    if (
      isHighlightWordDuplicate(
        plugin.settings.highlights?.words ?? [],
        nextText,
        index,
      )
    ) {
      new Notice(t("This word is already in the list"));
      return;
    }
    const h = ensureHighlights(plugin);
    const highlightWord = h.words[index];
    if (!highlightWord) return;
    highlightWord.text = nextText;
    await plugin.saveSettings();
    onRefresh();
    await rerenderHighlightViews();
  })();
}

async function deleteHighlightWord(
  plugin: HighlightsSettingsPlugin,
  word: StoredHighlightWord,
  index: number,
  onRefresh: () => void,
  {
    refreshHighlightStatusBarOnly,
    rerenderHighlightViews,
  }: HighlightViewRefreshers,
): Promise<void> {
  const confirmModal = new ConfirmDeleteModal(plugin.app, word.text);
  confirmModal.open();
  const shouldDelete = await confirmModal.waitForClose();
  if (!shouldDelete || plugin.isStorageWriteBlocked) return;
  const h = ensureHighlights(plugin);
  h.words.splice(index, 1);
  await plugin.saveSettings();
  new Notice(t('Deleted highlight word "{word}"', { word: word.text }));
  onRefresh();
  await refreshHighlightStatusBarOnly();
  await rerenderHighlightViews();
}

function renderHighlightWordRow(
  wordsContainer: HTMLElement,
  plugin: HighlightsSettingsPlugin,
  word: StoredHighlightWord,
  index: number,
  onRefresh: () => void,
  refreshers: HighlightViewRefreshers,
  disabled: boolean,
): void {
  const { rerenderHighlightViews } = refreshers;
  const matchMode = word.wholeWord ? t("Whole word") : t("Partial match");
  const enabledState = word.enabled ? t("Enabled") : t("Disabled");
  const statusParts = [matchMode, enabledState];
  if (word.caseSensitive) statusParts.push(t("Case sensitive"));

  const openEditModal = () => {
    editHighlightWord(plugin, word, index, onRefresh, refreshers);
  };

  const wordSetting = new Setting(wordsContainer)
    .setName(word.text)
    .setClass("rss-dashboard-highlight-word-setting")
    .setDesc(statusParts.join(" | "))
    .addColorPicker((colorPicker) =>
      colorPicker
        .setDisabled(disabled)
        .setValue(
          word.color || plugin.settings.highlights?.defaultColor || "#ffd700",
        )
        .onChange(async (value) => {
          if (plugin.isStorageWriteBlocked) return;
          const h = ensureHighlights(plugin);
          const highlightWord = h.words[index];
          if (!highlightWord) return;
          highlightWord.color = value;
          await plugin.saveSettings();
          await rerenderHighlightViews();
        }),
    )
    .addToggle((toggle) =>
      toggle
        .setValue(word.enabled)
        .setDisabled(disabled)
        .onChange(async (value) => {
          if (plugin.isStorageWriteBlocked) return;
          const h = ensureHighlights(plugin);
          const highlightWord = h.words[index];
          if (!highlightWord) return;
          highlightWord.enabled = value;
          await plugin.saveSettings();
          onRefresh();
          await rerenderHighlightViews();
        }),
    )
    .addButton((button) =>
      button
        .setButtonText(word.wholeWord ? t("Whole word") : t("Partial"))
        .setDisabled(disabled)
        .setTooltip(t("Toggle whole-word matching"))
        .onClick(async () => {
          if (plugin.isStorageWriteBlocked) return;
          const h = ensureHighlights(plugin);
          const highlightWord = h.words[index];
          if (!highlightWord) return;
          highlightWord.wholeWord = !highlightWord.wholeWord;
          await plugin.saveSettings();
          onRefresh();
          await rerenderHighlightViews();
        }),
    )
    .addButton((button) => {
      button
        .setButtonText(word.caseSensitive ? t("Case: on") : t("Case: off"))
        .setDisabled(disabled)
        .setTooltip(t("Toggle case sensitivity"));
      button.buttonEl.setAttribute(
        "aria-pressed",
        word.caseSensitive ? "true" : "false",
      );
      if (word.caseSensitive) button.setCta();
      return button.onClick(async () => {
        if (plugin.isStorageWriteBlocked) return;
        const h = ensureHighlights(plugin);
        const highlightWord = h.words[index];
        if (!highlightWord) return;
        highlightWord.caseSensitive = !highlightWord.caseSensitive;
        await plugin.saveSettings();
        onRefresh();
        await rerenderHighlightViews();
      });
    })
    .addButton((button) =>
      button
        .setDisabled(disabled)
        .setIcon("pencil")
        .setTooltip(t('Edit "{word}"', { word: word.text }))
        .onClick(openEditModal),
    )
    .addButton((button) => {
      settingsUiCompatibility.markDestructive(button);
      button
        .setDisabled(disabled)
        .setIcon("trash")
        .setTooltip(t('Delete "{word}"', { word: word.text }))
        .onClick(async () => {
          if (plugin.isStorageWriteBlocked) return;
          await deleteHighlightWord(plugin, word, index, onRefresh, refreshers);
        });
    });

  const controls = wordSetting.controlEl;
  const enabled = controls.querySelector(".checkbox-container");
  if (enabled) controls.before(enabled);
  const actions = Array.from(controls.children).slice(-2);
  const actionGroup = controls.createDiv({
    cls: "rss-dashboard-highlight-word-actions",
  });
  actionGroup.append(...actions);

  wordSetting.nameEl.addClass("rss-dashboard-highlight-word-name-click");
  setTooltip(wordSetting.nameEl, t('Edit "{word}"', { word: word.text }));
  wordSetting.nameEl.addEventListener("click", openEditModal);
}

export function renderHighlightWordList(
  containerEl: HTMLElement,
  plugin: HighlightsSettingsPlugin,
  onRefresh: () => void,
  refreshers: HighlightViewRefreshers,
  disabled: boolean,
): void {
  const words = plugin.settings.highlights?.words ?? [];
  // The row's description says the list is empty.
  if (words.length === 0) return;
  const wordsContainer = containerEl.createDiv({
    cls: "rss-dashboard-highlights-words-container",
  });
  words.forEach((word, index) => {
    renderHighlightWordRow(
      wordsContainer,
      plugin,
      word,
      index,
      onRefresh,
      refreshers,
      disabled,
    );
  });
}

// ── Add new word ──────────────────────────────────────────────────────────

export function renderNewHighlightWordForm(
  containerEl: HTMLElement,
  plugin: HighlightsSettingsPlugin,
  onRefresh: () => void,
  {
    refreshHighlightStatusBarOnly,
    rerenderHighlightViews,
  }: HighlightViewRefreshers,
  disabled: boolean,
): void {
  const newWordContainer = containerEl.createDiv();

  const wordInputSetting = new Setting(newWordContainer)
    .setName(t("Word or phrase"))
    .addText((text) => {
      text.setPlaceholder(t("Enter word to highlight")).setDisabled(disabled);
      addInputClearButton(text.inputEl, { fill: true }).disabled = disabled;
    });

  const wholeWordSetting = new Setting(newWordContainer)
    .setName(t("Whole word only"))
    .setDesc(t("Only highlight complete words (not partial matches)"))
    .addToggle((toggle) => toggle.setValue(false).setDisabled(disabled));

  const caseSensitiveSetting = new Setting(newWordContainer)
    .setName(t("Case sensitive"))
    .setDesc(t("Only match this word/phrase with exact letter case"))
    .addToggle((toggle) => toggle.setValue(false).setDisabled(disabled));

  const colorSetting = new Setting(newWordContainer)
    .setName(t("Highlight color"))
    .setClass("rss-dashboard-highlight-color-setting")
    .addColorPicker((colorPicker) =>
      colorPicker
        .setValue(plugin.settings.highlights?.defaultColor ?? "#ffd700")
        .setDisabled(disabled),
    );

  new Setting(newWordContainer).addButton((button) =>
    button
      .setButtonText(t("Add word"))
      .setDisabled(disabled)
      .onClick(async () => {
        if (plugin.isStorageWriteBlocked) return;
        const textInput = wordInputSetting.components[0] as unknown as {
          inputEl: HTMLInputElement;
        };
        const colorPicker = colorSetting.components[0] as unknown as {
          getValue: () => string;
        };
        const wholeWordToggle = wholeWordSetting.components[0] as unknown as {
          getValue: () => boolean;
        };
        const caseSensitiveToggle = caseSensitiveSetting
          .components[0] as unknown as {
          getValue: () => boolean;
        };

        const text = textInput.inputEl.value.trim();
        const color = colorPicker.getValue();
        const wholeWord = wholeWordToggle.getValue();
        const caseSensitive = caseSensitiveToggle.getValue();

        if (!text) {
          new Notice(t("Please enter a word to highlight"));
          return;
        }

        const h = ensureHighlights(plugin);

        if (isHighlightWordDuplicate(h.words, text)) {
          new Notice(t("This word is already in the list"));
          return;
        }

        h.words.push({
          id: `highlight-${Date.now()}`,
          text,
          color,
          enabled: true,
          wholeWord,
          caseSensitive,
          createdAt: Date.now(),
        });

        await plugin.saveSettings();
        onRefresh();
        await refreshHighlightStatusBarOnly();
        await rerenderHighlightViews();
      }),
  );
}
