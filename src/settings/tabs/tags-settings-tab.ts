/** Rows of the Tags settings page; tags-search-definitions.ts lists them. */
import { refuseWhileBlocked, type SettingsWriteState } from "../setting-rows";
import { type App, Notice, Setting, setIcon } from "obsidian";
import { addAutoTagControl } from "../auto-tag-setting";
import {
  DEFAULT_SETTINGS,
  type Folder,
  type RssDashboardSettings,
  type Tag,
} from "../../types/types";
import {
  applyTagAppearance,
  DEFAULT_TAG_COLOR,
  DEFAULT_TAG_TEXT_COLOR,
  sameTagColor,
  type TagAppearance,
} from "../../utils/tag-colors";
import { describeTagColor } from "../../utils/tag-color-palettes";
import { showEditTagModal } from "../../utils/tag-utils";
import { deleteTagFromSettings } from "../../utils/tag-settings";
import { confirmTagDeletion } from "../../modals/tag-deletion-confirmation";
import { DefaultTagColorsModal } from "../../modals/default-tag-colors-modal";
import { ConfirmActionModal } from "../modals/settings-modals";
import { renderTagShapeControl } from "./tag-shape-control";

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

function savedTagDefaults(settings: RssDashboardSettings): TagAppearance {
  return {
    background: settings.defaultTagColor ?? DEFAULT_TAG_COLOR,
    text: settings.defaultTagTextColor ?? DEFAULT_TAG_TEXT_COLOR,
  };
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
  heading.createSpan({ text: "After" });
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

/** What a row of the Tags page needs from the page that draws it. */
export interface TagsRowContext {
  plugin: TagsSettingsPlugin;
  /** Redraws the page, so a row drawn before storage was blocked snaps back. */
  refresh: () => void;
  /** Storage was blocked when the page was drawn: draw the controls off. */
  disabled: boolean;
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
/** Saves a change to the tags, then updates the open views and this page. */
async function saveTags({ plugin, refresh }: TagsRowContext): Promise<void> {
  await plugin.saveSettings();
  await plugin.refreshOpenTagColorViews();
  plugin.app.workspace.trigger("rss-dashboard:tags-mutated");
  refresh();
}

/**
 * Saves the colors new tags start with. Tags that inherit the old ones keep
 * them, so this never changes a tag that already exists.
 */
async function saveTagDefaults(
  ctx: TagsRowContext,
  after: TagAppearance,
): Promise<void> {
  const { plugin, refresh } = ctx;
  if (refuseWhileBlocked(plugin, refresh)) return;
  const before = savedTagDefaults(plugin.settings);
  const keepsBackground = sameTagColor(before.background, after.background);
  const keepsText = sameTagColor(before.text, after.text);
  if (keepsBackground && keepsText) return;
  pinInheritedDefaults(plugin.settings, {
    color: keepsBackground ? undefined : before.background,
    textColor: keepsText ? undefined : before.text,
  });
  plugin.settings.defaultTagColor = after.background;
  plugin.settings.defaultTagTextColor = after.text;
  await saveTags(ctx);
}

/** One default color: a button that shows it and opens the color dialog. */
export function mountDefaultColorRow(
  setting: Setting,
  ctx: TagsRowContext,
  name: "Background" | "Text",
): void {
  const { plugin, refresh } = ctx;
  const colors = savedTagDefaults(plugin.settings);
  const color = name === "Background" ? colors.background : colors.text;
  const label = describeTagColor(color);
  setting.settingEl.addClass("rss-dashboard-tag-row");
  const button = setting.controlEl.createEl("button", {
    cls: "rss-dashboard-tag-row-button",
    attr: {
      type: "button",
      "aria-label": `${name} of new tags: ${label}`,
      "aria-haspopup": "dialog",
    },
  });
  button
    .createSpan({ cls: "rss-dashboard-tag-color-palette-control-swatch" })
    .setCssProps({ "--tag-color-swatch": color });
  button.createSpan({ text: label });
  setIcon(
    button.createSpan({ cls: "rss-dashboard-tag-row-chevron" }),
    "chevron-right",
  );
  button.addEventListener("click", () => {
    if (refuseWhileBlocked(plugin, refresh)) return;
    new DefaultTagColorsModal(plugin.app, {
      colors,
      active: name,
      onSave: (after) => void saveTagDefaults(ctx, after),
    }).open();
  });
  if (ctx.disabled) disableRowControls(setting);
}

export function mountUseDefaultsEverywhere(
  setting: Setting,
  ctx: TagsRowContext,
): void {
  const { plugin, refresh } = ctx;
  setting.addButton((button) =>
    button.setButtonText("Change all tags").onClick(() => {
      void (async () => {
        if (refuseWhileBlocked(plugin, refresh)) return;
        const confirm = new ConfirmActionModal(plugin.app, {
          title: "Use this look on existing tags too?",
          message:
            "Every tag gets the default colors. Colors that you chose for a tag are removed.",
          confirmLabel: "Change all tags",
          renderPreview: (previewEl) =>
            renderResetPreview(previewEl, plugin.settings),
        });
        confirm.open();
        if (!(await confirm.waitForClose())) return;
        if (refuseWhileBlocked(plugin, refresh)) return;
        resetAllTagAppearance(plugin.settings);
        await saveTags(ctx);
        new Notice("All tags now use the default colors.");
      })();
    }),
  );
  if (ctx.disabled) disableRowControls(setting);
}

/**
 * After the page redraws, returns focus to the tag that was edited. The redraw
 * replaces the button that opened the dialog, so the modal's usual focus
 * restoration cannot reach it and a keyboard user would restart tabbing from
 * the top of the settings page.
 */
function focusTag(ownerDocument: Document, tagName: string): void {
  Array.from(
    ownerDocument.querySelectorAll<HTMLElement>(".rss-dashboard-tag-list-item"),
  )
    .find((element) => element.textContent?.trim() === tagName)
    ?.focus();
}

function openTagDialog(
  ctx: TagsRowContext,
  ownerDocument: Document,
  tag?: Tag,
): void {
  const { plugin, refresh } = ctx;
  if (refuseWhileBlocked(plugin, refresh)) return;
  showEditTagModal({
    app: plugin.app,
    settings: plugin.settings,
    tag: tag ?? { name: "" },
    isNew: !tag,
    onSave: async (saved) => {
      if (refuseWhileBlocked(plugin, refresh)) return;
      await saveTags(ctx);
      focusTag(ownerDocument, saved.name);
    },
    ...(tag && {
      onDelete: async () => {
        if (refuseWhileBlocked(plugin, refresh)) return false;
        if (!(await confirmTagDeletion(plugin.app, tag.name))) return false;
        if (refuseWhileBlocked(plugin, refresh)) return false;
        deleteTagFromSettings(plugin.settings, tag.name);
        await saveTags(ctx);
        return true;
      },
    }),
  });
}

/** The tag list: every tag as a chip that opens it, and the New tag button. */
export function mountTagList(setting: Setting, ctx: TagsRowContext): void {
  const { plugin } = ctx;
  const { settingEl } = setting;
  dropEarlierExtras(setting);
  settingEl.addClasses(["rss-dashboard-tag-row", "rss-dashboard-tag-list-row"]);
  setting.addButton((button) =>
    button
      .setButtonText("New tag")
      .setCta()
      .onClick(() => openTagDialog(ctx, settingEl.ownerDocument)),
  );
  const list = settingEl.createEl("ul", {
    cls: "rss-dashboard-tag-list-items",
    attr: { "aria-label": "Your tags", role: "list" },
  });
  for (const tag of plugin.settings.availableTags) {
    const item = list.createEl("li").createEl("button", {
      cls: "rss-dashboard-tag-list-item",
      attr: {
        type: "button",
        "aria-label": `Edit tag ${tag.name}`,
        "aria-haspopup": "dialog",
      },
    });
    applyTagAppearance(
      item.createSpan({
        cls: "rss-dashboard-tag-badge rss-dashboard-settings-tag-chip",
        text: tag.name,
      }),
      tag,
      plugin.settings,
    );
    item.addEventListener("click", () =>
      openTagDialog(ctx, settingEl.ownerDocument, tag),
    );
  }
  if (ctx.disabled) disableRowControls(setting);
}

/** The feed types with automatic tags; each picks from the tags on the page. */
export function getAutoTagSettings(
  plugin: TagsSettingsPlugin,
): AutoTagSettingConfig[] {
  return [
    {
      name: "Video articles",
      description:
        "RSS articles with a video. YouTube feeds have their own row.",
      menuTitle: "Select default video tags",
      getSelectedTagNames: () => plugin.settings.media.defaultVideoTags ?? [],
      setSelectedTagNames: (selected) => {
        plugin.settings.media.defaultVideoTags = selected;
      },
    },
    {
      name: "Mastodon",
      description: "",
      menuTitle: "Select default Mastodon tags",
      getSelectedTagNames: () =>
        plugin.settings.media.defaultMastodonTags ?? [],
      setSelectedTagNames: (selected) => {
        plugin.settings.media.defaultMastodonTags = selected;
      },
    },
    {
      name: "YouTube",
      description: "",
      menuTitle: "Select default YouTube tags",
      getSelectedTagNames: () => plugin.settings.media.defaultYouTubeTags ?? [],
      setSelectedTagNames: (selected) => {
        plugin.settings.media.defaultYouTubeTags = selected;
      },
    },
    {
      name: "Podcasts",
      description: "",
      menuTitle: "Select default podcast tags",
      getSelectedTagNames: () => plugin.settings.media.defaultPodcastTags ?? [],
      setSelectedTagNames: (selected) => {
        plugin.settings.media.defaultPodcastTags = selected;
      },
    },
    {
      name: "RSS",
      description: "",
      menuTitle: "Select default RSS tags",
      getSelectedTagNames: () => plugin.settings.media.defaultRssTags ?? [],
      setSelectedTagNames: (selected) => {
        plugin.settings.media.defaultRssTags = selected;
      },
    },
    {
      name: "Smallweb",
      description: "",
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
    button.setButtonText("Reset").onClick(async () => {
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
      new Notice("Automatic tags reset.");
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
