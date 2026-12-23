/** Focused renderers and helpers for the Highlights settings tab. */
import { createSettingsGroup } from "../settings-layout";
import { t } from "../../i18n";
import { Notice, Setting, setTooltip } from "obsidian";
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

function createHighlightViewRefreshers(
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

// ── Main toggle ───────────────────────────────────────────────────────────

function renderMainToggle(
  containerEl: HTMLElement,
  plugin: HighlightsSettingsPlugin,
  { rerenderHighlightViews }: HighlightViewRefreshers,
): void {
  new Setting(containerEl)
    .setName(t("Enable word highlighting"))
    .setDesc(
      t("Highlight specified words in article titles, summaries, and content"),
    )
    .addToggle((toggle) =>
      toggle
        .setValue(plugin.settings.highlights?.enabled ?? false)
        .onChange(async (value) => {
          const h = ensureHighlights(plugin);
          h.enabled = value;
          await plugin.saveSettings();
          await rerenderHighlightViews();
        }),
    );
}

// ── Highlight locations ───────────────────────────────────────────────────

function renderLocationSection(
  containerEl: HTMLElement,
  plugin: HighlightsSettingsPlugin,
  { rerenderHighlightViews }: HighlightViewRefreshers,
): void {
  new Setting(containerEl).setName(t("Highlight locations")).setHeading();
  containerEl.createEl("p", {
    text: t("Choose where to apply highlights:"),
    cls: "rss-dashboard-settings-description",
  });

  const renderLocationToggle = (
    name: string,
    desc: string,
    key: "highlightInTitles" | "highlightInSummaries" | "highlightInContent",
  ) => {
    new Setting(containerEl)
      .setName(name)
      .setDesc(desc)
      .addToggle((toggle) =>
        toggle
          .setValue(plugin.settings.highlights?.[key] ?? true)
          .onChange(async (value) => {
            const h = ensureHighlights(plugin);
            h[key] = value;
            await plugin.saveSettings();
            await rerenderHighlightViews();
          }),
      );
  };

  renderLocationToggle(
    t("Highlight in titles"),
    t("Apply highlights to article titles in the list/card view"),
    "highlightInTitles",
  );
  renderLocationToggle(
    t("Highlight in summaries"),
    t("Apply highlights to article summaries in card view and feed view"),
    "highlightInSummaries",
  );
  renderLocationToggle(
    t("Highlight in content"),
    t("Apply highlights to article content in reader view"),
    "highlightInContent",
  );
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
    if (nextTextRaw === null) return;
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
  { refreshHighlightStatusBarOnly }: HighlightViewRefreshers,
): Promise<void> {
  const confirmModal = new ConfirmDeleteModal(plugin.app, word.text);
  confirmModal.open();
  const shouldDelete = await confirmModal.waitForClose();
  if (!shouldDelete) return;
  const h = ensureHighlights(plugin);
  h.words.splice(index, 1);
  await plugin.saveSettings();
  new Notice(
    t(
      'Deleted highlight word "{word}". Refresh the dashboard to apply highlight changes.',
      { word: word.text },
    ),
  );
  onRefresh();
  await refreshHighlightStatusBarOnly();
}

function renderHighlightWordRow(
  wordsContainer: HTMLElement,
  plugin: HighlightsSettingsPlugin,
  word: StoredHighlightWord,
  index: number,
  onRefresh: () => void,
  refreshers: HighlightViewRefreshers,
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
        .setValue(
          word.color || plugin.settings.highlights?.defaultColor || "#ffd700",
        )
        .onChange(async (value) => {
          const h = ensureHighlights(plugin);
          const highlightWord = h.words[index];
          if (!highlightWord) return;
          highlightWord.color = value;
          await plugin.saveSettings();
          await rerenderHighlightViews();
        }),
    )
    .addToggle((toggle) =>
      toggle.setValue(word.enabled).onChange(async (value) => {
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
        .setTooltip(t("Toggle whole-word matching"))
        .onClick(async () => {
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
        .setTooltip(t("Toggle case sensitivity"));
      button.buttonEl.setAttribute(
        "aria-pressed",
        word.caseSensitive ? "true" : "false",
      );
      if (word.caseSensitive) button.setCta();
      return button.onClick(async () => {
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
        .setIcon("pencil")
        .setTooltip(t('Edit "{word}"', { word: word.text }))
        .onClick(openEditModal),
    )
    .addButton((button) => {
      settingsUiCompatibility.markDestructive(button);
      button
        .setIcon("trash")
        .setTooltip(t('Delete "{word}"', { word: word.text }))
        .onClick(async () => {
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

function renderWordsSection(
  containerEl: HTMLElement,
  plugin: HighlightsSettingsPlugin,
  onRefresh: () => void,
  refreshers: HighlightViewRefreshers,
): void {
  new Setting(containerEl).setName(t("Highlight words")).setHeading();
  containerEl.createEl("p", {
    text: t("Words and phrases to highlight in articles:"),
    cls: "rss-dashboard-settings-description",
  });

  const wordsContainer = containerEl.createDiv({
    cls: "rss-dashboard-highlights-words-container",
  });

  const words = plugin.settings.highlights?.words ?? [];
  if (words.length === 0) {
    wordsContainer.createEl("p", {
      text: t(
        "No highlight words configured. Add words below to highlight them in articles.",
      ),
      cls: "rss-dashboard-settings-note",
    });
  } else {
    words.forEach((word, index) => {
      renderHighlightWordRow(
        wordsContainer,
        plugin,
        word,
        index,
        onRefresh,
        refreshers,
      );
    });
  }
}

// ── Add new word ──────────────────────────────────────────────────────────

function renderAddWordSection(
  containerEl: HTMLElement,
  plugin: HighlightsSettingsPlugin,
  onRefresh: () => void,
  { refreshHighlightStatusBarOnly }: HighlightViewRefreshers,
): void {
  new Setting(containerEl).setName(t("Add new word")).setHeading();

  const newWordContainer = containerEl.createDiv();

  const wordInputSetting = new Setting(newWordContainer)
    .setName(t("Word or phrase"))
    .addText((text) => {
      text.setPlaceholder(t("Enter word to highlight"));
      addInputClearButton(text.inputEl);
    });

  const wholeWordSetting = new Setting(newWordContainer)
    .setName(t("Whole word only"))
    .setDesc(t("Only highlight complete words (not partial matches)"))
    .addToggle((toggle) => toggle.setValue(false));

  const caseSensitiveSetting = new Setting(newWordContainer)
    .setName(t("Case sensitive"))
    .setDesc(t("Only match this word/phrase with exact letter case"))
    .addToggle((toggle) => toggle.setValue(false));

  const colorSetting = new Setting(newWordContainer)
    .setName(t("Highlight color"))
    .addColorPicker((colorPicker) =>
      colorPicker.setValue(
        plugin.settings.highlights?.defaultColor ?? "#ffd700",
      ),
    );

  new Setting(newWordContainer).addButton((button) =>
    button.setButtonText(t("Add word")).onClick(async () => {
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
    }),
  );
}

// ── Section composition ───────────────────────────────────────────────────

export function renderHighlightsSettingsSections(
  containerEl: HTMLElement,
  plugin: HighlightsSettingsPlugin,
  onRefresh: () => void,
): void {
  const refreshers = createHighlightViewRefreshers(plugin);
  renderMainToggle(createSettingsGroup(containerEl), plugin, refreshers);
  renderLocationSection(createSettingsGroup(containerEl), plugin, refreshers);
  renderWordsSection(
    createSettingsGroup(containerEl),
    plugin,
    onRefresh,
    refreshers,
  );
  renderAddWordSection(
    createSettingsGroup(containerEl),
    plugin,
    onRefresh,
    refreshers,
  );
}
