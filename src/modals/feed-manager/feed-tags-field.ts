import { Setting, setIcon } from "obsidian";
import type { Tag } from "../../types/types";
import { createTagMultiSelectMenuController } from "../../components/tag-multi-select-menu";
import { createIconButton } from "../../utils/icon-button";
import {
  applyTagAppearance,
  type TagAppearanceSettings,
} from "../../utils/tag-colors";

interface FeedTagsFieldOptions {
  availableTags: readonly Tag[];
  appearance?: TagAppearanceSettings;
  /** Tags the feed gets from the Tags settings; read on every refresh. */
  getInheritedTags(): readonly Tag[];
  getCustomTags(): string[];
  setCustomTags(names: string[]): void;
}

/** The feed's automatic tags: inherited ones, and its own with a remove button. */
export function renderFeedTagsField(
  parent: HTMLElement,
  options: FeedTagsFieldOptions,
): { refresh(): void } {
  const { availableTags, appearance } = options;
  const setting = new Setting(parent).setName("Auto-tags");
  setting.settingEl.addClasses(["rss-feed-form-row", "rss-feed-tags-row"]);
  const list = setting.controlEl.createDiv({ cls: "rss-feed-tags" });
  const chips = list.createSpan({ cls: "rss-feed-tags-chips" });
  const addButton = list.createEl("button", {
    cls: "rss-feed-tags-add",
    attr: {
      type: "button",
      "aria-haspopup": "dialog",
      "aria-expanded": "false",
    },
  });
  setIcon(addButton.createSpan({ attr: { "aria-hidden": "true" } }), "plus");
  addButton.createSpan({ text: "Add tag" });
  addButton.disabled = availableTags.length === 0;
  const note = setting.controlEl.createDiv({
    cls: "rss-feed-tags-note",
  });

  // A tag that was deleted from the settings no longer applies.
  const known = new Set(availableTags.map((tag) => tag.name));
  const selected = new Set(
    options
      .getCustomTags()
      .map((name) => name.trim())
      .filter((name) => known.has(name)),
  );

  const addChip = (tag: Tag, cls: string): HTMLElement => {
    const chip = chips.createSpan({ cls: ["rss-dashboard-tag-badge", cls] });
    chip.createSpan({ text: tag.name });
    if (appearance) applyTagAppearance(chip, tag, appearance);
    return chip;
  };

  const refresh = () => {
    chips.empty();
    const inherited = options.getInheritedTags();
    for (const tag of inherited) addChip(tag, "rss-feed-tag-inherited");
    for (const tag of availableTags) {
      if (!selected.has(tag.name)) continue;
      createIconButton({
        parent: addChip(tag, "rss-feed-tag-custom"),
        cls: "rss-feed-tag-remove",
        label: `Remove ${tag.name}`,
        icon: "x",
        onClick: () => {
          selected.delete(tag.name);
          options.setCustomTags([...selected]);
          refresh();
          addButton.focus();
        },
      });
    }
    const names = inherited.map((tag) => tag.name).join(", ");
    note.textContent = names
      ? `${names} ${inherited.length === 1 ? "comes" : "come"} from your Tags settings.`
      : "";
    note.hidden = !names;
  };

  const menu = createTagMultiSelectMenuController({
    trigger: addButton,
    availableTags,
    tagAppearanceSettings: appearance,
    selectedSet: selected,
    emptySummary: "None",
    mobileSheetTitle: "Select auto-tags",
    onSelectionChange: (next) => {
      selected.clear();
      for (const name of next) selected.add(name);
      refresh();
    },
    onChange: (next) => options.setCustomTags(next),
  });
  addButton.addEventListener("click", () => menu.toggle());

  refresh();
  return { refresh };
}
