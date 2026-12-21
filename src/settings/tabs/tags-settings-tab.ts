/**
 * Tags Settings Tab renderer.
 *
 * Extracted from the monolithic settings-tab.ts.
 * Exports:
 *   - renderTagsSettingsTab(containerEl, plugin, onRefresh)
 */
import { refuseWhileBlocked, type SettingsWriteState } from "../setting-rows";
import {
  type App,
  type ButtonComponent,
  Notice,
  Setting,
  setIcon,
} from "obsidian";
import { settingsUiCompatibility } from "../settings-ui-compat";
import { addAutoTagControl } from "../auto-tag-setting";
import {
  DEFAULT_SETTINGS,
  type Folder,
  type RssDashboardSettings,
  type Tag,
} from "../../types/types";
import {
  applyTagAppearance,
  createTagWithAppearanceChanges,
  DEFAULT_TAG_COLOR,
  DEFAULT_TAG_TEXT_COLOR,
  sameTagColor,
} from "../../utils/tag-colors";
import { showEditTagModal } from "../../utils/tag-utils";
import { deleteTagFromSettings } from "../../utils/tag-settings";
import {
  ApplyTagDefaultsModal,
  ConfirmActionModal,
} from "../modals/settings-modals";
import {
  refreshTagShapeSampleColors,
  renderTagShapeControl,
} from "./tag-shape-control";
import { addTagColorPaletteControl } from "../../components/tag-color-palette-control";
import { addRandomizeColorButton } from "../../components/tag-color-randomize-button";
import { addInputClearButton } from "../../utils/input-clear-button";
import { addTagOpacityControl } from "../../components/tag-opacity-control";
import { colorRgb } from "../../utils/tag-colors";

/** The slice of the plugin the Tags page reads and writes. */
export interface TagsSettingsPlugin extends SettingsWriteState {
  app: App;
  settings: RssDashboardSettings;
  saveSettings(): Promise<void>;
  refreshOpenTagColorViews(): Promise<void>;
}
interface AutoTagSettingConfig {
  name: string;
  description: string;
  menuTitle: string;
  getSelectedTagNames: () => string[];
  setSelectedTagNames: (selected: string[]) => void;
}

function forEachFolderTag(folders: Folder[], visit: (tag: Tag) => void): void {
  for (const folder of folders) {
    folder.autoTags?.forEach(visit);
    forEachFolderTag(folder.subfolders, visit);
  }
}

/** Visits every stored copy of a tag: the palette, article tags and folder auto-tags. */
function forEachStoredTag(
  settings: RssDashboardSettings,
  visit: (tag: Tag) => void,
): void {
  settings.availableTags.forEach(visit);
  for (const feed of settings.feeds) {
    for (const item of feed.items) {
      item.tags?.forEach(visit);
    }
  }
  forEachFolderTag(settings.folders, visit);
}

function resetAllTagAppearance(settings: RssDashboardSettings): void {
  forEachStoredTag(settings, (tag) => {
    delete tag.color;
    delete tag.textColor;
  });
}

/**
 * Gives every tag that still inherits a default its own copy of the value it
 * shows today, so changing the default afterwards leaves it looking the same.
 */
function pinInheritedDefaults(
  settings: RssDashboardSettings,
  pins: { color?: string; textColor?: string },
): void {
  forEachStoredTag(settings, (tag) => {
    if (pins.color !== undefined && tag.color === undefined) {
      tag.color = pins.color;
    }
    if (pins.textColor !== undefined && tag.textColor === undefined) {
      tag.textColor = pins.textColor;
    }
  });
}

interface TagDefaults {
  background: string;
  text: string;
}

function savedTagDefaults(settings: RssDashboardSettings): TagDefaults {
  return {
    background: settings.defaultTagColor ?? DEFAULT_TAG_COLOR,
    text: settings.defaultTagTextColor ?? DEFAULT_TAG_TEXT_COLOR,
  };
}

function addDefaultOpacityRow(
  setting: HTMLElement,
  color: string,
  label: string,
  onChange: () => void,
): ReturnType<typeof addTagOpacityControl> {
  return addTagOpacityControl(setting, color, label, onChange);
}

function updateDefaultOpacityDraft(
  draft: TagDefaults,
  key: keyof TagDefaults,
  opacity: ReturnType<typeof addTagOpacityControl>,
  syncDraft: () => void,
): void {
  draft[key] = opacity.value();
  syncDraft();
}

function syncDefaultColorInput(
  input: HTMLInputElement | null,
  opacity: ReturnType<typeof addTagOpacityControl>,
  draft: TagDefaults,
  key: keyof TagDefaults,
  syncDraft: () => void,
): void {
  input?.addEventListener("input", () => {
    opacity.setColor(input.value);
    draft[key] = opacity.value();
    syncDraft();
  });
}

function styleAsDefaultTag(chip: HTMLElement, defaults: TagDefaults): void {
  applyTagAppearance(
    chip,
    { name: chip.textContent ?? "" },
    {
      availableTags: [],
      defaultTagColor: defaults.background,
      defaultTagTextColor: defaults.text,
    },
  );
}

/** The confirm dialog's sample: a tag that uses the defaults, now and after. */
function renderDefaultsChangePreview(
  previewEl: HTMLElement,
  before: TagDefaults,
  after: TagDefaults,
): void {
  const heading = previewEl.createDiv({
    cls: "rss-dashboard-confirm-preview-heading",
  });
  heading.createSpan({ text: "Now" });
  heading.createSpan({ attr: { "aria-hidden": "true" } });
  heading.createSpan({ text: "After" });
  const row = previewEl.createDiv({ cls: "rss-dashboard-confirm-preview-row" });
  styleAsDefaultTag(
    row.createSpan({ cls: "rss-dashboard-tag-badge", text: "Tag" }),
    before,
  );
  setIcon(
    row.createSpan({
      cls: "rss-dashboard-confirm-preview-arrow",
      attr: { "aria-hidden": "true" },
    }),
    "chevron-right",
  );
  styleAsDefaultTag(
    row.createSpan({ cls: "rss-dashboard-tag-badge", text: "Tag" }),
    after,
  );
}

function refreshRenderedTagChips(
  containerEl: HTMLElement,
  plugin: TagsSettingsPlugin,
): void {
  for (const chip of containerEl.querySelectorAll<HTMLElement>(
    ".rss-dashboard-settings-tag-chip",
  )) {
    const tag = plugin.settings.availableTags.find(
      (candidate) =>
        candidate.name.toLowerCase() === chip.textContent?.trim().toLowerCase(),
    );
    if (tag) applyTagAppearance(chip, tag, plugin.settings);
  }
  refreshTagShapeSampleColors(containerEl, plugin.settings);
}

function updatePristineAddTagColorInputs(
  containerEl: HTMLElement,
  plugin: TagsSettingsPlugin,
): void {
  const defaults = [
    {
      selector: ".rss-dashboard-tag-new-background-color",
      value: colorRgb(plugin.settings.defaultTagColor ?? DEFAULT_TAG_COLOR),
    },
    {
      selector: ".rss-dashboard-tag-new-text-color",
      value: colorRgb(
        plugin.settings.defaultTagTextColor ?? DEFAULT_TAG_TEXT_COLOR,
      ),
    },
  ];

  for (const { selector, value } of defaults) {
    const input = containerEl.querySelector<HTMLInputElement>(selector);
    if (!input) continue;
    const previousDefault = input.dataset.rssDashboardDefaultColor;
    if (
      previousDefault !== undefined &&
      input.value.toLowerCase() === previousDefault.toLowerCase()
    ) {
      input.value = value;
      const ownerWindow = input.ownerDocument.defaultView;
      if (ownerWindow) {
        input.dispatchEvent(new ownerWindow.Event("input", { bubbles: true }));
        input.dispatchEvent(new ownerWindow.Event("change", { bubbles: true }));
      }
    }
    input.dataset.rssDashboardDefaultColor = value;
  }
}

const RESET_PREVIEW_LIMIT = 8;

function hasAppearanceOverride(tag: Tag): boolean {
  return tag.color !== undefined || tag.textColor !== undefined;
}

/**
 * Shows each tag that has its own colors as it looks now and as it will look
 * once the global defaults apply, so the reset is judged before it happens.
 */
function renderResetPreview(
  previewEl: HTMLElement,
  settings: RssDashboardSettings,
): void {
  const overridden = settings.availableTags.filter(hasAppearanceOverride);
  if (overridden.length === 0) {
    previewEl.createEl("p", {
      cls: "rss-dashboard-confirm-preview-empty",
      text: "No tag has custom colors, so nothing will change.",
    });
    return;
  }
  const defaults = {
    availableTags: [],
    defaultTagColor: settings.defaultTagColor ?? DEFAULT_TAG_COLOR,
    defaultTagTextColor: settings.defaultTagTextColor ?? DEFAULT_TAG_TEXT_COLOR,
  };
  const heading = previewEl.createDiv({
    cls: "rss-dashboard-confirm-preview-heading",
  });
  heading.createSpan({ text: "Now" });
  heading.createSpan({ attr: { "aria-hidden": "true" } });
  heading.createSpan({ text: "After reset" });
  for (const tag of overridden.slice(0, RESET_PREVIEW_LIMIT)) {
    const row = previewEl.createDiv({
      cls: "rss-dashboard-confirm-preview-row",
    });
    const before = row.createSpan({
      cls: "rss-dashboard-tag-badge",
      text: tag.name,
    });
    applyTagAppearance(before, tag, settings);
    setIcon(
      row.createSpan({
        cls: "rss-dashboard-confirm-preview-arrow",
        attr: { "aria-hidden": "true" },
      }),
      "chevron-right",
    );
    const after = row.createSpan({
      cls: "rss-dashboard-tag-badge",
      text: tag.name,
    });
    applyTagAppearance(after, { name: tag.name }, defaults);
  }
  const hidden = overridden.length - RESET_PREVIEW_LIMIT;
  if (hidden > 0) {
    previewEl.createEl("p", {
      cls: "rss-dashboard-confirm-preview-more",
      text: `and ${hidden} more`,
    });
  }
}

/**
 * Asks how far the draft defaults should reach, then saves them: to every tag
 * that inherits them, or only to tags created from now on (existing inheriting
 * tags are pinned to today's colors first).
 */
async function applyDraftDefaults(
  containerEl: HTMLElement,
  plugin: TagsSettingsPlugin,
  draft: TagDefaults,
  onApplied: () => void,
  refresh: () => void,
): Promise<void> {
  if (refuseWhileBlocked(plugin, refresh)) return;
  const before = savedTagDefaults(plugin.settings);
  const after = { ...draft };
  const confirm = new ApplyTagDefaultsModal(plugin.app, {
    renderPreview: (previewEl) =>
      renderDefaultsChangePreview(previewEl, before, after),
  });
  confirm.open();
  const choice = await confirm.waitForClose();
  if (choice === "cancel") return;
  if (refuseWhileBlocked(plugin, refresh)) return;
  if (choice === "future") {
    pinInheritedDefaults(plugin.settings, {
      color: sameTagColor(before.background, after.background)
        ? undefined
        : before.background,
      textColor: sameTagColor(before.text, after.text)
        ? undefined
        : before.text,
    });
  }
  plugin.settings.defaultTagColor = after.background;
  plugin.settings.defaultTagTextColor = after.text;
  refreshRenderedTagChips(containerEl, plugin);
  updatePristineAddTagColorInputs(containerEl, plugin);
  onApplied();
  await plugin.saveSettings();
  await plugin.refreshOpenTagColorViews();
  plugin.app.workspace.trigger("rss-dashboard:tags-mutated");
  new Notice(
    choice === "all"
      ? "Tag defaults updated for all tags."
      : "New defaults apply to tags created from now on.",
  );
}

/** What a row of the Tags page needs from the page that draws it. */
export interface TagsRowContext {
  plugin: TagsSettingsPlugin;
  /** Redraws the page, so a row drawn before storage was blocked snaps back. */
  refresh: () => void;
  /** Storage was blocked when the page was drawn: draw the controls off. */
  disabled: boolean;
}
/** The topmost ancestor of a row: where the page's tag chips and samples live. */
function pageRootOf(el: HTMLElement): HTMLElement {
  let top = el;
  while (top.parentElement) top = top.parentElement;
  return top;
}
/**
 * Obsidian draws a row again on the same element, keeping what a mount appended
 * to it. Drop those blocks first so a redraw does not stack a second copy.
 */
function dropEarlierExtras(setting: Setting): void {
  Array.from(setting.settingEl.children).forEach((child) => {
    if (
      !child.classList.contains("setting-item-info") &&
      !child.classList.contains("setting-item-control")
    ) {
      child.remove();
    }
  });
}
function disableRowControls(setting: Setting): void {
  setting.setDisabled(true);
  setting.settingEl
    .querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>(
      "button, input, select",
    )
    .forEach((control) => {
      control.disabled = true;
    });
}
/** The draft colors the Background, Text, Preview and Apply rows share. */
export interface TagDefaultsSession {
  draft: TagDefaults;
  sync: () => void;
  setPreview: (chip: HTMLElement) => void;
  setApply: (button: ButtonComponent) => void;
}
export function createTagDefaultsSession(
  plugin: TagsSettingsPlugin,
): TagDefaultsSession {
  const draft = savedTagDefaults(plugin.settings);
  let previewChip: HTMLElement | undefined;
  let applyButton: ButtonComponent | undefined;
  const sync = (): void => {
    if (previewChip) styleAsDefaultTag(previewChip, draft);
    const saved = savedTagDefaults(plugin.settings);
    applyButton?.setDisabled(
      sameTagColor(draft.background, saved.background) &&
        sameTagColor(draft.text, saved.text),
    );
  };
  return {
    draft,
    sync,
    setPreview: (chip) => {
      previewChip = chip;
      sync();
    },
    setApply: (button) => {
      applyButton = button;
      sync();
    },
  };
}
const DEFAULT_COLOR_ROWS = {
  background: {
    fieldName: "Background",
    inputClass: "rss-dashboard-tag-default-background",
    opacityLabel: "Default background opacity",
  },
  text: {
    fieldName: "Text",
    inputClass: "rss-dashboard-tag-default-text",
    opacityLabel: "Default text opacity",
  },
} as const;
export function mountDefaultColorRow(
  setting: Setting,
  ctx: TagsRowContext,
  session: TagDefaultsSession,
  key: keyof TagDefaults,
): void {
  dropEarlierExtras(setting);
  const row = DEFAULT_COLOR_ROWS[key];
  const { draft, sync } = session;
  setting.settingEl.addClass(
    "rss-dashboard-tag-default-color-setting",
    "rss-dashboard-tag-color-setting",
  );
  let opacity: ReturnType<typeof addTagOpacityControl> | undefined;
  setting.addColorPicker((colorPicker) => {
    colorPicker.setValue(colorRgb(draft[key]));
    colorPicker.onChange((color) => {
      opacity?.setColor(color);
      draft[key] = opacity?.value() ?? draft[key];
      sync();
    });
  });
  setting.controlEl.querySelector("input")?.addClass(row.inputClass);
  const input = setting.controlEl.querySelector<HTMLInputElement>(
    'input[type="color"]',
  );
  if (input) {
    addTagColorPaletteControl({
      container: setting.controlEl,
      input,
      fieldName: row.fieldName,
      showFieldLabels: false,
      showValueReadout: false,
    });
    addRandomizeColorButton({ input });
  }
  opacity = addDefaultOpacityRow(
    setting.settingEl,
    draft[key],
    row.opacityLabel,
    () => updateDefaultOpacityDraft(draft, key, opacity!, sync),
  );
  syncDefaultColorInput(input, opacity, draft, key, sync);
  if (ctx.disabled) disableRowControls(setting);
}
export function mountDefaultsPreview(
  setting: Setting,
  session: TagDefaultsSession,
): void {
  setting.settingEl.addClass("rss-dashboard-tag-defaults-preview-card");
  session.setPreview(
    setting.controlEl.createSpan({
      cls: "rss-dashboard-tag-badge rss-dashboard-tag-defaults-preview",
      text: "Preview",
    }),
  );
}
export function mountApplyDefaults(
  setting: Setting,
  ctx: TagsRowContext,
  session: TagDefaultsSession,
): void {
  setting.settingEl.addClass("rss-dashboard-tag-apply-defaults");
  setting.addButton((button) => {
    session.setApply(button);
    button
      .setButtonText("Apply")
      .setCta()
      .onClick(() => {
        void applyDraftDefaults(
          pageRootOf(setting.settingEl),
          ctx.plugin,
          session.draft,
          session.sync,
          ctx.refresh,
        );
      });
  });
  if (ctx.disabled) disableRowControls(setting);
}
export function mountResetAllTags(setting: Setting, ctx: TagsRowContext): void {
  const { plugin, refresh } = ctx;
  setting.addButton((button) =>
    button.setButtonText("Reset all tags to defaults").onClick(() => {
      void (async () => {
        if (refuseWhileBlocked(plugin, refresh)) return;
        const confirm = new ConfirmActionModal(plugin.app, {
          title: "Reset all tags to defaults?",
          message: "All tag background and text overrides will be cleared.",
          confirmLabel: "Reset",
          renderPreview: (previewEl) =>
            renderResetPreview(previewEl, plugin.settings),
        });
        confirm.open();
        if (!(await confirm.waitForClose())) return;
        if (refuseWhileBlocked(plugin, refresh)) return;
        resetAllTagAppearance(plugin.settings);
        refreshRenderedTagChips(pageRootOf(setting.settingEl), plugin);
        await plugin.saveSettings();
        await plugin.refreshOpenTagColorViews();
        plugin.app.workspace.trigger("rss-dashboard:tags-mutated");
        new Notice("All tags now use the global appearance defaults.");
      })();
    }),
  );
  if (ctx.disabled) disableRowControls(setting);
}
/**
 * After the tab re-renders, returns focus to the edited row's pencil. The
 * refresh replaces the button that opened the dialog, so the modal's usual
 * focus restoration cannot reach it and a keyboard user would restart tabbing
 * from the top of the settings page.
 */
function focusTagRowEditor(ownerDocument: Document, tagName: string): void {
  const chip = Array.from(
    ownerDocument.querySelectorAll<HTMLElement>(
      ".rss-dashboard-settings-tag-chip",
    ),
  ).find((element) => element.textContent?.trim() === tagName);
  chip
    ?.closest(".setting-item")
    ?.querySelector<HTMLButtonElement>("button")
    ?.focus();
}

/**
 * One row of the Tags list: the tag shown as a chip in its own color, a pencil
 * that opens the shared Edit tag dialog, and the delete button.
 */
function renderTagSettingsRow(
  parent: HTMLElement,
  plugin: TagsSettingsPlugin,
  tag: Tag,
  onRefresh: () => void,
): void {
  const tagSetting = new Setting(parent);
  const tagChip = tagSetting.nameEl.createSpan({
    cls: "rss-dashboard-tag-badge rss-dashboard-settings-tag-chip",
    text: tag.name,
  });
  applyTagAppearance(tagChip, tag, plugin.settings);

  tagSetting
    .addButton((button) =>
      button
        .setIcon("pencil")
        .setTooltip("Edit tag")
        .onClick(() => {
          if (refuseWhileBlocked(plugin, onRefresh)) return;
          showEditTagModal({
            app: plugin.app,
            settings: plugin.settings,
            tag,
            onSave: async (updatedTag) => {
              if (refuseWhileBlocked(plugin, onRefresh)) return;
              const ownerDocument = parent.ownerDocument;
              await plugin.saveSettings();
              await plugin.refreshOpenTagColorViews();
              plugin.app.workspace.trigger("rss-dashboard:tags-mutated");
              onRefresh();
              focusTagRowEditor(ownerDocument, updatedTag.name);
            },
          });
        }),
    )
    .addButton((button) => {
      settingsUiCompatibility.markDestructive(button);
      button
        .setIcon("trash")
        .setTooltip("Delete tag")
        .onClick(() => {
          void (async () => {
            if (refuseWhileBlocked(plugin, onRefresh)) return;
            const confirm = new ConfirmActionModal(plugin.app, {
              title: "Delete tag?",
              message: `"${tag.name}" will be removed from your tags and from every article using it.`,
              confirmLabel: "Delete",
            });
            confirm.open();
            const shouldDelete = await confirm.waitForClose();
            if (!shouldDelete) return;
            if (refuseWhileBlocked(plugin, onRefresh)) return;
            deleteTagFromSettings(plugin.settings, tag.name);
            await plugin.saveSettings();
            await plugin.refreshOpenTagColorViews();
            plugin.app.workspace.trigger("rss-dashboard:tags-mutated");
            onRefresh();
          })();
        });
    });
}

function createAddTagColorSetting(
  parent: HTMLElement,
  label: string,
  fieldName: string,
  color: string,
  className: string,
): { setting: Setting; input: HTMLInputElement | null } {
  const setting = new Setting(parent)
    .setName(label)
    .addColorPicker((picker) => picker.setValue(colorRgb(color)));
  setting.settingEl.addClass("rss-dashboard-tag-color-setting");
  const input = setting.controlEl.querySelector<HTMLInputElement>(
    'input[type="color"]',
  );
  if (input) {
    input.classList.add(className);
    input.dataset.rssDashboardDefaultColor = colorRgb(color);
    addTagColorPaletteControl({
      container: setting.controlEl,
      input,
      fieldName,
      showFieldLabels: false,
      showValueReadout: false,
    });
    addRandomizeColorButton({ input });
  }
  return { setting, input };
}

function renderAddTagSection(
  containerEl: HTMLElement,
  plugin: TagsSettingsPlugin,
  onRefresh: () => void,
): void {
  new Setting(containerEl).setName("Add new tag").setHeading();

  const newTagContainer = containerEl.createDiv();

  const defaultTagColor = plugin.settings.defaultTagColor ?? DEFAULT_TAG_COLOR;
  const defaultTagTextColor =
    plugin.settings.defaultTagTextColor ?? DEFAULT_TAG_TEXT_COLOR;
  let updateNewTagPreview = () => {};
  const { setting: tagColorSetting, input: tagColorInput } =
    createAddTagColorSetting(
      newTagContainer,
      "Tag color",
      "Background",
      defaultTagColor,
      "rss-dashboard-tag-new-background-color",
    );
  const backgroundOpacity = addTagOpacityControl(
    tagColorSetting.settingEl,
    defaultTagColor,
    "Background opacity",
    () => updateNewTagPreview(),
  );
  tagColorInput?.addEventListener("input", () =>
    backgroundOpacity.setColor(tagColorInput.value),
  );
  tagColorInput?.addEventListener("change", () =>
    backgroundOpacity.setColor(tagColorInput.value),
  );
  const { setting: tagTextColorSetting, input: tagTextColorInput } =
    createAddTagColorSetting(
      newTagContainer,
      "Tag text color",
      "Text",
      defaultTagTextColor,
      "rss-dashboard-tag-new-text-color",
    );
  const textOpacity = addTagOpacityControl(
    tagTextColorSetting.settingEl,
    defaultTagTextColor,
    "Text opacity",
    () => updateNewTagPreview(),
  );
  tagTextColorInput?.addEventListener("input", () =>
    textOpacity.setColor(tagTextColorInput.value),
  );
  tagTextColorInput?.addEventListener("change", () =>
    textOpacity.setColor(tagTextColorInput.value),
  );

  let nameInput: { inputEl: HTMLInputElement } | undefined;
  const nameSetting = new Setting(newTagContainer)
    .setName("Tag name")
    .addText((text) => {
      text.setPlaceholder("Enter tag name");
      addInputClearButton(text.inputEl);
      nameInput = text;
    });
  nameSetting.settingEl.addClass("rss-dashboard-tag-new-name-setting");
  const newTagPreview = nameSetting.controlEl.createSpan({
    cls: "rss-dashboard-tag-badge rss-dashboard-tag-new-preview",
    text: "Preview",
  });
  updateNewTagPreview = (): void => {
    const name = nameInput?.inputEl.value.trim() || "Preview";
    newTagPreview.textContent = name;
    const defaults = savedTagDefaults(plugin.settings);
    applyTagAppearance(
      newTagPreview,
      {
        name,
        color: backgroundOpacity.value(),
        textColor: textOpacity.value(),
      },
      {
        availableTags: [],
        defaultTagColor: defaults.background,
        defaultTagTextColor: defaults.text,
      },
    );
  };
  nameInput?.inputEl.addEventListener("input", updateNewTagPreview);
  for (const input of [tagColorInput, tagTextColorInput]) {
    input?.addEventListener("input", updateNewTagPreview);
    input?.addEventListener("change", updateNewTagPreview);
  }
  updateNewTagPreview();
  nameSetting.addButton((button) =>
    button.setButtonText("Add tag").onClick(() => {
      void (async () => {
        if (!nameInput) return;
        if (refuseWhileBlocked(plugin, onRefresh)) return;
        const name = nameInput.inputEl.value.trim();

        if (!name) {
          new Notice("Please enter a tag name!");
          return;
        }
        const duplicate = plugin.settings.availableTags.some(
          (tag) => tag.name.toLowerCase() === name.toLowerCase(),
        );
        if (duplicate) {
          new Notice("A tag with this name already exists!");
          return;
        }

        plugin.settings.availableTags.push(
          createTagWithAppearanceChanges(
            name,
            {
              background: backgroundOpacity.value(),
              text: textOpacity.value(),
            },
            {
              background: !sameTagColor(
                backgroundOpacity.value(),
                plugin.settings.defaultTagColor ?? DEFAULT_TAG_COLOR,
              ),
              text: !sameTagColor(
                textOpacity.value(),
                plugin.settings.defaultTagTextColor ?? DEFAULT_TAG_TEXT_COLOR,
              ),
            },
          ),
        );
        await plugin.saveSettings();
        onRefresh();
      })();
    }),
  );
}

/** The six default-tag pickers; each picks from the tags on the page. */
export function getAutoTagSettings(
  plugin: TagsSettingsPlugin,
): AutoTagSettingConfig[] {
  return [
    {
      name: "Tag for video articles",
      description:
        "Default tag for RSS articles with detected video content (YouTube feeds use the dedicated tag below)",
      menuTitle: "Select default video tags",
      getSelectedTagNames: () => plugin.settings.media.defaultVideoTags ?? [],
      setSelectedTagNames: (selected) => {
        plugin.settings.media.defaultVideoTags = selected;
      },
    },
    {
      name: "Default Mastodon tag",
      description: "Default tag for Mastodon feeds",
      menuTitle: "Select default Mastodon tags",
      getSelectedTagNames: () =>
        plugin.settings.media.defaultMastodonTags ?? [],
      setSelectedTagNames: (selected) => {
        plugin.settings.media.defaultMastodonTags = selected;
      },
    },
    {
      name: "Default YouTube tag",
      description: "Tag used for auto-tagged YouTube content",
      menuTitle: "Select default YouTube tags",
      getSelectedTagNames: () => plugin.settings.media.defaultYouTubeTags ?? [],
      setSelectedTagNames: (selected) => {
        plugin.settings.media.defaultYouTubeTags = selected;
      },
    },
    {
      name: "Default podcast tag",
      description: "Default tag for podcast episodes",
      menuTitle: "Select default podcast tags",
      getSelectedTagNames: () => plugin.settings.media.defaultPodcastTags ?? [],
      setSelectedTagNames: (selected) => {
        plugin.settings.media.defaultPodcastTags = selected;
      },
    },
    {
      name: "Default RSS tag",
      description: "Default tag for RSS articles",
      menuTitle: "Select default RSS tags",
      getSelectedTagNames: () => plugin.settings.media.defaultRssTags ?? [],
      setSelectedTagNames: (selected) => {
        plugin.settings.media.defaultRssTags = selected;
      },
    },
    {
      name: "Default smallweb tag",
      description: "Default tag for smallweb articles",
      menuTitle: "Select default smallweb tags",
      getSelectedTagNames: () =>
        plugin.settings.media.defaultSmallwebTags ?? [],
      setSelectedTagNames: (selected) => {
        plugin.settings.media.defaultSmallwebTags = selected;
      },
    },
  ];
}
export function mountAutoTagRow(
  setting: Setting,
  ctx: TagsRowContext,
  config: AutoTagSettingConfig,
): void {
  const { plugin } = ctx;
  addAutoTagControl(setting, {
    app: plugin.app,
    appearance: plugin.settings,
    selectedNames: config.getSelectedTagNames(),
    pickerTitle: config.menuTitle,
    onApply: async (selected) => {
      if (refuseWhileBlocked(plugin, ctx.refresh)) return;
      config.setSelectedTagNames(selected);
      await plugin.saveSettings();
    },
  });
  if (ctx.disabled) disableRowControls(setting);
}
export function mountResetTagNames(
  setting: Setting,
  ctx: TagsRowContext,
): void {
  const { plugin, refresh } = ctx;
  setting.addButton((button) => {
    button.setButtonText("Reset tag names").onClick(async () => {
      if (refuseWhileBlocked(plugin, refresh)) return;
      const d = DEFAULT_SETTINGS.media;
      plugin.settings.media.defaultVideoTag = d.defaultVideoTag;
      plugin.settings.media.defaultVideoTags = d.defaultVideoTags;
      plugin.settings.media.defaultYouTubeTag = d.defaultYouTubeTag;
      plugin.settings.media.defaultYouTubeTags = d.defaultYouTubeTags;
      plugin.settings.media.defaultPodcastTags = d.defaultPodcastTags;
      plugin.settings.media.defaultRssTag = d.defaultRssTag;
      plugin.settings.media.defaultRssTags = d.defaultRssTags;
      plugin.settings.media.defaultSmallwebTag = d.defaultSmallwebTag;
      plugin.settings.media.defaultSmallwebTags = d.defaultSmallwebTags;
      plugin.settings.media.defaultMastodonTag = d.defaultMastodonTag;
      plugin.settings.media.defaultMastodonTags = d.defaultMastodonTags;
      await plugin.saveSettings();
      new Notice("Tag names restored to defaults.");
      refresh();
    });
  });
  if (ctx.disabled) disableRowControls(setting);
}
/** The Tag shape row: the shape presets, drawn inside the row. */
export function mountTagShape(setting: Setting, ctx: TagsRowContext): void {
  dropEarlierExtras(setting);
  setting.settingEl.addClass("rss-dashboard-tag-shape-row");
  renderTagShapeControl(setting.settingEl, ctx.plugin, {
    embedded: true,
    onBlocked: ctx.refresh,
  });
  if (ctx.disabled) disableRowControls(setting);
}
/** The Tags editor row: the tag list and the Add new tag form, inside the row. */
export function mountTagsEditor(setting: Setting, ctx: TagsRowContext): void {
  const { plugin, refresh } = ctx;
  dropEarlierExtras(setting);
  setting.settingEl.addClass("rss-dashboard-tags-editor-row");
  const editor = setting.settingEl.createDiv({
    cls: "rss-dashboard-tags-editor",
  });
  const tagsContainer = editor.createDiv({
    cls: "rss-dashboard-tags-container rss-dashboard-settings-group",
  });
  for (const tag of plugin.settings.availableTags) {
    renderTagSettingsRow(tagsContainer, plugin, tag, refresh);
  }
  renderAddTagSection(
    editor.createDiv({ cls: "rss-dashboard-settings-group" }),
    plugin,
    refresh,
  );
  if (ctx.disabled) disableRowControls(setting);
}
