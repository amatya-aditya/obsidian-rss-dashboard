/**
 * Article Saving Settings Tab renderer.
 *
 * Extracted from the monolithic settings-tab.ts.
 * Exports:
 *   - renderArticleSavingSettingsTab(containerEl, plugin, onRefresh)
 */
import { createSettingsGroup } from "../settings-layout";
import { t } from "../../i18n";
import { Notice, Setting, normalizePath } from "obsidian";
import type { App } from "obsidian";
import {
  DEFAULT_SETTINGS,
  type SavedTemplate,
  type SaveVersion,
} from "../../types/types";
import {
  isSaveVersion,
  resolveSaveVersion,
  SAVE_VERSION_OPTIONS,
} from "../../utils/save-version";
import { VaultFolderSuggest } from "../../components/folder-suggest";
import {
  ConfirmActionModal,
  SavedTemplateEditorModal,
} from "../modals/settings-modals";
import { clearTemplateAssignments } from "../../utils/saved-template-utils";
import { addSettingsSlider } from "../settings-slider";
import { settingsUiCompatibility } from "../settings-ui-compat";
import { addActionButtonContent } from "../../utils/action-button-content";
import { renderTemplateVariableHelp } from "../template-variable-help";
import { addInputClearButton } from "../../utils/input-clear-button";
import { MINIMAL_ARTICLE_TEMPLATE } from "../../utils/minimal-article-template";

export interface ArticleSavingPluginLike {
  app: App;
  settings: {
    articleSaving: {
      defaultFolder: string;
      addSavedTag: boolean;
      saveVersion: SaveVersion;
      fetchTimeout: number | undefined;
      defaultTemplate: string;
      savedTemplates?: SavedTemplate[] | undefined;
      globalDefaultTemplateId?: string;
    };
    feeds: { url: string; customTemplate?: string }[];
  };
  saveSettings: () => Promise<void>;
}

// Translated when called, not at import, so the active language is the one in
// effect when the settings tab is drawn.
function getArticleTemplateHint(template: string): string {
  return template === DEFAULT_SETTINGS.articleSaving.defaultTemplate
    ? t(
        "The built-in template. It is used when neither the feed nor the global default saved template sets one.",
      )
    : t(
        "Your custom template. It is used when neither the feed nor the global default saved template sets one. Frontmatter properties can start at the beginning of each line.",
      );
}

/** The label of a save version in the Default save version dropdown. */
function saveVersionOptionLabel(version: SaveVersion): string {
  switch (version) {
    case "rss":
      return t("RSS content");
    case "fetched":
      return t("Fetched content");
  }
}

export function renderArticleSavingSettingsTab(
  containerEl: HTMLElement,
  plugin: ArticleSavingPluginLike,
  onRefresh: () => void,
): void {
  const saving = createSettingsGroup(containerEl);
  new Setting(saving)
    .setName(t("Save path"))
    .setClass("rss-dashboard-settings-full-width")
    .setDesc(
      t(
        "Default folder to save articles. Leave it blank to save to the vault root.",
      ),
    )
    .addText((text) => {
      text
        .setValue(plugin.settings.articleSaving.defaultFolder)
        .onChange(async (value) => {
          const normalized = normalizePath(value.trim());
          plugin.settings.articleSaving.defaultFolder =
            normalized === "/" ? "" : normalized;
          await plugin.saveSettings();
        });
      new VaultFolderSuggest(plugin.app, text.inputEl);
      addInputClearButton(text.inputEl, { label: t("Clear folder") });
    });

  new Setting(saving)
    .setName(t("Add saved tag"))
    .setDesc(t("Automatically add the saved tag to saved articles"))
    .addToggle((toggle) =>
      toggle
        .setValue(plugin.settings.articleSaving.addSavedTag)
        .onChange(async (value) => {
          plugin.settings.articleSaving.addSavedTag = value;
          await plugin.saveSettings();
        }),
    );

  new Setting(saving)
    .setName(t("Default save version"))
    .setDesc(
      t(
        "Choose what {{content}} saves. RSS content is the feed item's content, falling back to the feed description, then the summary. Fetched content is the article page; if fetching fails, the RSS content is saved and marked as a fallback. {{content}} controls placement in the template; {{summary}} keeps its existing output.",
      ),
    )
    .addDropdown((dropdown) => {
      for (const option of SAVE_VERSION_OPTIONS) {
        dropdown.addOption(option.value, saveVersionOptionLabel(option.value));
      }
      dropdown
        .setValue(resolveSaveVersion(plugin.settings.articleSaving))
        .onChange(async (value) => {
          if (!isSaveVersion(value)) return;
          plugin.settings.articleSaving.saveVersion = value;
          await plugin.saveSettings();
        });
    });

  const timeoutSetting = new Setting(saving)
    .setName(t("Fetch timeout"))
    .setDesc(
      t(
        "Timeout in seconds for fetching full article content (prevents hanging)",
      ),
    );
  const defaultTimeout = DEFAULT_SETTINGS.articleSaving.fetchTimeout;
  addSettingsSlider(timeoutSetting, {
    value: plugin.settings.articleSaving.fetchTimeout || defaultTimeout,
    defaultValue: defaultTimeout,
    min: 5,
    max: 30,
    format: (value) => t("{value} seconds", { value }),
    apply: async (value) => {
      plugin.settings.articleSaving.fetchTimeout = value;
      await plugin.saveSettings();
    },
  });

  renderDefaultTemplateSection(
    createSettingsGroup(containerEl),
    plugin,
    onRefresh,
  );

  renderSavedTemplatesList(createSettingsGroup(containerEl), plugin, onRefresh);
}

function renderDefaultTemplateSection(
  containerEl: HTMLElement,
  plugin: ArticleSavingPluginLike,
  onRefresh: () => void,
): void {
  // ── Default template ──────────────────────────────────────────────────────
  new Setting(containerEl).setName(t("Default template")).setHeading();
  containerEl.createEl("p", {
    cls: "rss-dashboard-settings-note",
    text: t(
      "Article saves use a feed-assigned template first, then the global default saved template, then the standalone fallback below. The saved tag remains a global option; a saved template can set its own save version.",
    ),
  });

  const templateContainer = containerEl.createDiv();

  const templateSetting = new Setting(templateContainer)
    .setName(t("Default article template"))
    .setDesc(
      getArticleTemplateHint(plugin.settings.articleSaving.defaultTemplate),
    );

  const templateInput = templateContainer.createEl("textarea", {
    attr: { rows: "10" },
    cls: "rss-dashboard-template-input",
  });
  templateInput.value = plugin.settings.articleSaving.defaultTemplate;
  const articleSaving = plugin.settings.articleSaving;
  const shippedTemplate = DEFAULT_SETTINGS.articleSaving.defaultTemplate;

  const resolveGlobalDefaultName = (): string | undefined => {
    const id = articleSaving.globalDefaultTemplateId;
    if (!id) return undefined;
    return (articleSaving.savedTemplates ?? []).find(
      (template) => template.id === id,
    )?.name;
  };

  const templateStatusEl = templateContainer.createDiv({
    cls: "rss-dashboard-template-status",
    attr: { role: "status", "aria-live": "polite" },
  });

  const templateBtnRow = containerEl.createDiv({
    cls: "rss-dashboard-template-btn-row",
  });

  const createTemplateButton = (
    iconName: string,
    label: string,
  ): HTMLButtonElement => {
    const button = templateBtnRow.createEl("button", {
      cls: "rss-dashboard-template-btn",
      attr: { type: "button" },
    });
    addActionButtonContent(button, iconName, label);
    return button;
  };

  const useAsDefaultBtn = createTemplateButton(
    "circle-check-big",
    t("Use as default"),
  );
  const saveAsTemplateBtn = createTemplateButton("save", t("Save as template"));
  const resetBtn = createTemplateButton("rotate-ccw", t("Reset"));
  const clearBtn = createTemplateButton("eraser", t("Clear"));
  settingsUiCompatibility.markDestructiveElement(clearBtn);

  const syncTemplateState = (): void => {
    const globalName = resolveGlobalDefaultName();
    templateStatusEl.setText(
      globalName === undefined
        ? t("Default saves use: the template above")
        : t("Default saves use: {name}", { name: globalName }),
    );
    // Use as default stays focusable and bright while the box is already the
    // default: `aria-disabled` plus the state class, never native `disabled`.
    const boxIsDefault = globalName === undefined;
    useAsDefaultBtn.toggleClass("is-default", boxIsDefault);
    if (boxIsDefault) useAsDefaultBtn.setAttribute("aria-disabled", "true");
    else useAsDefaultBtn.removeAttribute("aria-disabled");
    const nextDisabled = new Map<HTMLButtonElement, boolean>([
      [resetBtn, templateInput.value === shippedTemplate],
      [clearBtn, templateInput.value === MINIMAL_ARTICLE_TEMPLATE],
    ]);
    // A focused button that disables itself drops keyboard focus to the page
    // body (Chromium blurs it the moment `disabled` is set), so hand focus to
    // the one button that is never a no-op first. Ask each button's own
    // document: the settings window is another window, so the active document
    // can differ and `instanceof` fails across realms.
    const losesFocus = [...nextDisabled].some(
      ([button, disabled]) =>
        disabled && button.ownerDocument.activeElement === button,
    );
    if (losesFocus) saveAsTemplateBtn.focus();
    nextDisabled.forEach((disabled, button) => {
      button.disabled = disabled;
    });
    templateSetting.setDesc(getArticleTemplateHint(templateInput.value));
  };
  syncTemplateState();

  templateInput.addEventListener("change", () => {
    void (async () => {
      articleSaving.defaultTemplate = templateInput.value;
      syncTemplateState();
      await plugin.saveSettings();
    })();
  });

  useAsDefaultBtn.onclick = () => {
    if (useAsDefaultBtn.getAttribute("aria-disabled") === "true") return;
    void (async () => {
      articleSaving.globalDefaultTemplateId = undefined;
      syncTemplateState();
      await plugin.saveSettings();
    })();
  };

  const confirmThenSetBox = async (
    options: {
      title: string;
      message: string;
      confirmLabel: string;
    },
    nextTemplate: string,
    notice: string,
  ): Promise<void> => {
    const confirm = new ConfirmActionModal(plugin.app, options);
    confirm.open();
    const shouldApply = await confirm.waitForClose();
    if (!shouldApply) return;
    templateInput.value = nextTemplate;
    articleSaving.defaultTemplate = nextTemplate;
    syncTemplateState();
    await plugin.saveSettings();
    new Notice(notice);
  };

  // The confirmation dialogs below keep their English text on purpose: the
  // dialog class has its own buttons, and the dialogs are translated together
  // in a separate batch. The notices that follow them are translated.
  resetBtn.onclick = () => {
    void confirmThenSetBox(
      {
        title: "Reset template?",
        message:
          "This replaces the default article template with the built-in template. Saved templates are not changed.",
        confirmLabel: "Reset",
      },
      shippedTemplate,
      t("Template reset to default"),
    );
  };

  clearBtn.onclick = () => {
    void confirmThenSetBox(
      {
        title: "Clear template?",
        message:
          "This replaces the default article template with a minimal {{content}} template. Saved templates are not changed.",
        confirmLabel: "Clear",
      },
      MINIMAL_ARTICLE_TEMPLATE,
      t("Template cleared"),
    );
  };

  saveAsTemplateBtn.onclick = () => {
    void saveBoxAsTemplate(plugin, onRefresh);
  };

  renderTemplateVariables(containerEl);
}

/** The collapsible variable reference, expanded when the section first renders. */
function renderTemplateVariables(containerEl: HTMLElement): void {
  const details = containerEl.createEl("details", {
    cls: "rss-dashboard-template-variables",
    attr: { open: "true" },
  });
  details.createEl("summary", { text: t("Template variables") });
  const helpText = details.createDiv({
    cls: "setting-item-description rss-dashboard-template-help",
  });

  renderTemplateVariableHelp(helpText);
}

async function saveBoxAsTemplate(
  plugin: ArticleSavingPluginLike,
  onRefresh: () => void,
): Promise<void> {
  const modal = new SavedTemplateEditorModal(
    plugin.app,
    {
      name: "",
      template: plugin.settings.articleSaving.defaultTemplate,
      defaultFolder: "",
      filenamePattern: "",
      makeGlobalDefault: false,
    },
    plugin.settings.articleSaving.savedTemplates || [],
    undefined,
    resolveSaveVersion(plugin.settings.articleSaving),
  );
  modal.open();
  const result = await modal.waitForClose();
  if (!result) return;
  const newTemplate: SavedTemplate = {
    id: `template-${Date.now()}`,
    name: result.name,
    template: result.template,
    defaultFolder: result.defaultFolder,
    filenamePattern: result.filenamePattern,
    ...(result.saveVersion ? { saveVersion: result.saveVersion } : {}),
    includeArticleReferencesAndCredits:
      result.includeArticleReferencesAndCredits ?? false,
  };
  const savedTemplates = (plugin.settings.articleSaving.savedTemplates ??= []);
  savedTemplates.push(newTemplate);
  if (result.makeGlobalDefault) {
    plugin.settings.articleSaving.globalDefaultTemplateId = newTemplate.id;
  }
  await plugin.saveSettings();
  new Notice(t('Template "{name}" saved', { name: newTemplate.name }));
  onRefresh();
}

function renderSavedTemplatesList(
  containerEl: HTMLElement,
  plugin: ArticleSavingPluginLike,
  onRefresh: () => void,
): void {
  // ── Saved templates ───────────────────────────────────────────────────────
  new Setting(containerEl).setName(t("Saved templates")).setHeading();

  const savedTemplates = plugin.settings.articleSaving.savedTemplates || [];

  if (savedTemplates.length === 0) {
    containerEl.createEl("p", {
      text: t(
        "No saved templates yet. Save the current template using the button above.",
      ),
      cls: "rss-dashboard-settings-note rss-dashboard-no-saved-templates",
    });
  } else {
    const templatesContainer = containerEl.createDiv({
      cls: "rss-dashboard-saved-templates",
    });

    savedTemplates.forEach((template, index) => {
      new Setting(templatesContainer)
        .setName(template.name)
        .setDesc(
          template.id === plugin.settings.articleSaving.globalDefaultTemplateId
            ? t("Global default")
            : "",
        )
        .addButton((button) =>
          button.setButtonText(t("Edit")).onClick(async () => {
            const current =
              plugin.settings.articleSaving.savedTemplates?.[index];
            if (!current) return;
            const editor = new SavedTemplateEditorModal(
              plugin.app,
              {
                name: current.name,
                template: current.template,
                defaultFolder: current.defaultFolder || "",
                filenamePattern: current.filenamePattern || "",
                makeGlobalDefault:
                  current.id ===
                  plugin.settings.articleSaving.globalDefaultTemplateId,
                saveVersion: current.saveVersion,
                includeArticleReferencesAndCredits:
                  current.includeArticleReferencesAndCredits,
              },
              plugin.settings.articleSaving.savedTemplates || [],
              current.id,
              resolveSaveVersion(plugin.settings.articleSaving),
            );
            editor.open();
            const result = await editor.waitForClose();
            if (!result) return;
            current.name = result.name;
            current.template = result.template;
            current.defaultFolder = result.defaultFolder;
            current.filenamePattern = result.filenamePattern;
            current.saveVersion = result.saveVersion;
            current.includeArticleReferencesAndCredits =
              result.includeArticleReferencesAndCredits ?? false;
            if (result.makeGlobalDefault) {
              plugin.settings.articleSaving.globalDefaultTemplateId =
                current.id;
            } else if (
              plugin.settings.articleSaving.globalDefaultTemplateId ===
              current.id
            ) {
              plugin.settings.articleSaving.globalDefaultTemplateId = undefined;
            }
            await plugin.saveSettings();
            new Notice(t('Template "{name}" updated', { name: current.name }));
            onRefresh();
          }),
        )
        .addButton((button) =>
          button
            .setIcon("trash")
            .setTooltip(t("Delete this template"))
            .onClick(() => {
              void (async () => {
                const templates = plugin.settings.articleSaving.savedTemplates;
                if (!templates) return;
                const confirm = new ConfirmActionModal(plugin.app, {
                  title: "Delete this template?",
                  message: `"${template.name}" will be removed. Feeds using it fall back to the global default.`,
                  confirmLabel: "Delete",
                });
                confirm.open();
                const shouldDelete = await confirm.waitForClose();
                if (!shouldDelete) return;
                const deleted = templates.splice(index, 1)[0];
                if (
                  deleted?.id ===
                  plugin.settings.articleSaving.globalDefaultTemplateId
                ) {
                  plugin.settings.articleSaving.globalDefaultTemplateId =
                    undefined;
                }
                if (deleted) {
                  clearTemplateAssignments(plugin.settings.feeds, deleted.id);
                }
                await plugin.saveSettings();
                new Notice(
                  t('Template "{name}" deleted', { name: template.name }),
                );
                onRefresh();
              })();
            }),
        );
    });
  }
}
