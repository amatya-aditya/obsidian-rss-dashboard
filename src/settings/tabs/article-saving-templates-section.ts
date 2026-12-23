/**
 * Article saving template controls for the native Article saving page: the
 * default template box and its actions, the variable reference, and the list
 * of saved templates.
 */
import { Notice, Setting } from "obsidian";
import type { App } from "obsidian";
import { t } from "../../i18n";
import {
  DEFAULT_SETTINGS,
  type SavedTemplate,
  type SaveVersion,
} from "../../types/types";
import { resolveSaveVersion } from "../../utils/save-version";
import {
  ConfirmActionModal,
  SavedTemplateEditorModal,
} from "../modals/settings-modals";
import { clearTemplateAssignments } from "../../utils/saved-template-utils";
import { settingsUiCompatibility } from "../settings-ui-compat";
import { addActionButtonContent } from "../../utils/action-button-content";
import { renderTemplateVariableHelp } from "../template-variable-help";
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
  /** Read at the moment of each change, so a page opened earlier is locked too. */
  isStorageWriteBlocked?: boolean;
}

// Translated when called, not at import, so the active language is the one in
// effect when the page is drawn.
function getArticleTemplateHint(template: string): string {
  return template === DEFAULT_SETTINGS.articleSaving.defaultTemplate
    ? t(
        "The built-in template. It is used when neither the feed nor the global default saved template sets one.",
      )
    : t(
        "Your custom template. It is used when neither the feed nor the global default saved template sets one. Frontmatter properties can start at the beginning of each line.",
      );
}

/**
 * Turns a row into a bare host for a block that is not a preference. It gets a
 * preference row's inset unless its content brings its own.
 */
function mountBlock(setting: Setting, inset = true): HTMLElement {
  setting.settingEl.empty();
  setting.settingEl.removeClass("setting-item");
  return setting.settingEl.createDiv({
    cls: inset
      ? "rss-dashboard-settings-reviewed rss-dashboard-article-saving-block"
      : "rss-dashboard-settings-reviewed",
  });
}

/** The explanatory note above the default template. */
export function mountTemplatePrecedenceNote(setting: Setting): void {
  mountBlock(setting).createEl("p", {
    cls: "rss-dashboard-settings-note",
    text: t(
      "Article saves use a feed-assigned template first, then the global default saved template, then the standalone fallback below. The saved tag remains a global option; a saved template can set its own save version.",
    ),
  });
}

/** The collapsible variable reference, expanded when the section first renders. */
export function mountTemplateVariables(setting: Setting): void {
  const details = mountBlock(setting).createEl("details", {
    cls: "rss-dashboard-template-variables",
    attr: { open: "true" },
  });
  details.createEl("summary", { text: t("Template variables") });
  const helpText = details.createDiv({
    cls: "setting-item-description rss-dashboard-template-help",
  });
  renderTemplateVariableHelp(helpText);
}

/**
 * The default template box and its buttons are two rows that share one state:
 * the box, the hint, the status line and the button states follow each other.
 */
export class DefaultTemplateControls {
  private buttonsLocked = false;
  private blockedReason = "";
  private templateSetting: Setting | null = null;
  private templateInput: HTMLTextAreaElement | null = null;
  private statusEl: HTMLElement | null = null;
  private buttons: {
    useAsDefault: HTMLButtonElement;
    saveAs: HTMLButtonElement;
    reset: HTMLButtonElement;
    clear: HTMLButtonElement;
  } | null = null;

  constructor(
    private readonly plugin: ArticleSavingPluginLike,
    private readonly refresh: () => void,
  ) {}

  private get articleSaving(): ArticleSavingPluginLike["settings"]["articleSaving"] {
    return this.plugin.settings.articleSaving;
  }

  private get blocked(): boolean {
    return this.plugin.isStorageWriteBlocked === true;
  }

  /** The box itself, in the searchable **Default article template** row. */
  mountBox(setting: Setting, disabled: boolean, blockedReason = ""): void {
    this.templateSetting = setting;
    this.blockedReason = blockedReason;
    const input = setting.controlEl.createEl("textarea", {
      attr: { rows: "10" },
      cls: "rss-dashboard-template-input",
    });
    input.value = this.articleSaving.defaultTemplate;
    input.disabled = disabled;
    this.templateInput = input;
    // The hint can change height, which moves the buttons under it. It follows
    // the typing, so nothing moves when a button click blurs the box (#2200).
    input.addEventListener("input", () => this.sync());
    input.addEventListener("change", () => {
      void (async () => {
        if (this.blocked) {
          // A page drawn before storage became blocked restores what is stored.
          input.value = this.articleSaving.defaultTemplate;
          this.sync();
          return;
        }
        this.articleSaving.defaultTemplate = input.value;
        this.sync();
        await this.plugin.saveSettings();
      })();
    });
    this.sync();
  }

  /** The status line and the four buttons, outside Settings search. */
  mountActions(setting: Setting, disabled: boolean): void {
    const host = mountBlock(setting);
    this.statusEl = host.createDiv({
      cls: "rss-dashboard-template-status",
      attr: { role: "status", "aria-live": "polite" },
    });
    const row = host.createDiv({ cls: "rss-dashboard-template-btn-row" });
    const createButton = (
      iconName: string,
      label: string,
    ): HTMLButtonElement => {
      const button = row.createEl("button", {
        cls: "rss-dashboard-template-btn",
        attr: { type: "button" },
      });
      addActionButtonContent(button, iconName, label);
      return button;
    };
    const buttons = {
      useAsDefault: createButton("circle-check-big", t("Use as default")),
      saveAs: createButton("save", t("Save as template")),
      reset: createButton("rotate-ccw", t("Reset")),
      clear: createButton("eraser", t("Clear")),
    };
    settingsUiCompatibility.markDestructiveElement(buttons.clear);
    this.buttons = buttons;
    this.buttonsLocked = disabled;

    buttons.useAsDefault.onclick = () => {
      if (this.blocked) return;
      if (buttons.useAsDefault.getAttribute("aria-disabled") === "true") return;
      void (async () => {
        this.articleSaving.globalDefaultTemplateId = undefined;
        this.sync();
        await this.plugin.saveSettings();
      })();
    };
    // The confirmation dialogs keep their English text on purpose: the dialog
    // class has its own buttons, and the dialogs are translated together later.
    buttons.reset.onclick = () => {
      if (this.blocked) return;
      void this.confirmThenSetBox(
        {
          title: "Reset template?",
          message:
            "This replaces the default article template with the built-in template. Saved templates are not changed.",
          confirmLabel: "Reset",
        },
        DEFAULT_SETTINGS.articleSaving.defaultTemplate,
        t("Template reset to default"),
      );
    };
    buttons.clear.onclick = () => {
      if (this.blocked) return;
      void this.confirmThenSetBox(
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
    buttons.saveAs.onclick = () => {
      if (this.blocked) return;
      void saveBoxAsTemplate(this.plugin, this.refresh);
    };
    this.sync();
  }

  private resolveGlobalDefaultName(): string | undefined {
    const id = this.articleSaving.globalDefaultTemplateId;
    if (!id) return undefined;
    return (this.articleSaving.savedTemplates ?? []).find(
      (template) => template.id === id,
    )?.name;
  }

  private sync(): void {
    const { templateInput, buttons } = this;
    const globalName = this.resolveGlobalDefaultName();
    const status =
      globalName === undefined
        ? t("Default saves use: the template above")
        : t("Default saves use: {name}", { name: globalName });
    // Rewriting the same text would announce the live region on every keystroke.
    if (this.statusEl && this.statusEl.textContent !== status) {
      this.statusEl.setText(status);
    }
    if (buttons) {
      // Use as default stays focusable and bright while the box is already the
      // default: `aria-disabled` plus the state class, never native `disabled`.
      const boxIsDefault = this.resolveGlobalDefaultName() === undefined;
      buttons.useAsDefault.toggleClass("is-default", boxIsDefault);
      if (boxIsDefault || this.buttonsLocked) {
        buttons.useAsDefault.setAttribute("aria-disabled", "true");
      } else buttons.useAsDefault.removeAttribute("aria-disabled");
      const text = templateInput?.value ?? this.articleSaving.defaultTemplate;
      const nextDisabled = new Map<HTMLButtonElement, boolean>([
        [
          buttons.reset,
          this.buttonsLocked ||
            text === DEFAULT_SETTINGS.articleSaving.defaultTemplate,
        ],
        [
          buttons.clear,
          this.buttonsLocked || text === MINIMAL_ARTICLE_TEMPLATE,
        ],
        [buttons.saveAs, this.buttonsLocked],
      ]);
      // A focused button that disables itself drops keyboard focus to the page
      // body (Chromium blurs it the moment `disabled` is set), so hand focus to
      // the one button that is never a no-op first. Ask each button's own
      // document: the settings window is another window, so the active document
      // can differ and `instanceof` fails across realms.
      const losesFocus = [...nextDisabled].some(
        ([button, disabled]) =>
          disabled &&
          button !== buttons.saveAs &&
          button.ownerDocument.activeElement === button,
      );
      if (losesFocus) buttons.saveAs.focus();
      nextDisabled.forEach((disabled, button) => {
        button.disabled = disabled;
      });
    }
    const hint = getArticleTemplateHint(
      templateInput?.value ?? this.articleSaving.defaultTemplate,
    );
    this.templateSetting?.setDesc(
      this.blockedReason ? `${hint} ${this.blockedReason}` : hint,
    );
  }

  private async confirmThenSetBox(
    options: { title: string; message: string; confirmLabel: string },
    nextTemplate: string,
    notice: string,
  ): Promise<void> {
    const confirm = new ConfirmActionModal(this.plugin.app, options);
    confirm.open();
    const shouldApply = await confirm.waitForClose();
    // Storage can become blocked while the confirmation is open.
    if (!shouldApply || this.blocked) return;
    if (this.templateInput) this.templateInput.value = nextTemplate;
    this.articleSaving.defaultTemplate = nextTemplate;
    this.sync();
    await this.plugin.saveSettings();
    new Notice(notice);
  }
}

async function saveBoxAsTemplate(
  plugin: ArticleSavingPluginLike,
  refresh: () => void,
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
  if (!result || plugin.isStorageWriteBlocked) return;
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
  refresh();
}

/** The saved templates, each with **Edit** and **Delete**, outside Settings search. */
export function mountSavedTemplates(
  setting: Setting,
  plugin: ArticleSavingPluginLike,
  refresh: () => void,
  disabled: boolean,
): void {
  const savedTemplates = plugin.settings.articleSaving.savedTemplates || [];
  // The rows are settings of their own and carry the inset; the note does not.
  const host = mountBlock(setting, savedTemplates.length === 0);

  if (savedTemplates.length === 0) {
    host.createEl("p", {
      text: t(
        "No saved templates yet. Save the current template using the button above.",
      ),
      cls: "rss-dashboard-settings-note rss-dashboard-no-saved-templates",
    });
    return;
  }
  const templatesContainer = host.createDiv({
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
        button
          .setButtonText(t("Edit"))
          .setDisabled(disabled)
          .onClick(async () => {
            if (plugin.isStorageWriteBlocked) return;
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
            if (!result || plugin.isStorageWriteBlocked) return;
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
            refresh();
          }),
      )
      .addButton((button) =>
        button
          .setIcon("trash")
          .setTooltip(t("Delete this template"))
          .setDisabled(disabled)
          .onClick(() => {
            void (async () => {
              if (plugin.isStorageWriteBlocked) return;
              const templates = plugin.settings.articleSaving.savedTemplates;
              if (!templates) return;
              const confirm = new ConfirmActionModal(plugin.app, {
                title: "Delete this template?",
                message: `"${template.name}" will be removed. Feeds using it fall back to the global default.`,
                confirmLabel: "Delete",
              });
              confirm.open();
              const shouldDelete = await confirm.waitForClose();
              if (!shouldDelete || plugin.isStorageWriteBlocked) return;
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
              refresh();
            })();
          }),
      );
  });
}
