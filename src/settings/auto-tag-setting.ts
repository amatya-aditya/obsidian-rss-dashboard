import { Setting, setIcon } from "obsidian";
import type { App } from "obsidian";
import type { Tag } from "../types/types";
import { AccessibleModal } from "../utils/accessible-modal";
import {
  applyTagAppearance,
  type TagAppearanceSettings,
} from "../utils/tag-colors";

interface AutoTagSettingOptions {
  app: App;
  appearance: TagAppearanceSettings;
  selectedNames: readonly string[];
  pickerTitle: string;
  onApply: (names: string[]) => Promise<void>;
}

function addChip(
  parent: HTMLElement,
  tag: Tag,
  appearance: TagAppearanceSettings,
): void {
  const chip = parent.createSpan({
    cls: "rss-dashboard-tag-badge rss-dashboard-settings-tag-chip",
    text: tag.name,
  });
  applyTagAppearance(chip, tag, appearance);
}

class AutoTagPicker extends AccessibleModal {
  constructor(
    private readonly options: AutoTagSettingOptions,
    private readonly selected: ReadonlySet<string>,
  ) {
    super(options.app);
  }

  onOpen(): void {
    const { contentEl, options } = this;
    contentEl.addClass("rss-dashboard-auto-tag-dialog");
    new Setting(contentEl).setName(options.pickerTitle).setHeading();
    const list = contentEl.createDiv({ cls: "rss-dashboard-auto-tag-options" });
    const choices = options.appearance.availableTags.map((tag) => {
      const label = list.createEl("label");
      const input = label.createEl("input", { type: "checkbox" });
      input.checked = this.selected.has(tag.name);
      addChip(label, tag, options.appearance);
      return { name: tag.name, input };
    });
    new Setting(contentEl)
      .addButton((button) =>
        button.setButtonText("Cancel").onClick(() => this.close()),
      )
      .addButton((button) =>
        button
          .setButtonText("Apply")
          .setCta()
          .onClick(() => {
            const next = choices
              .filter(({ input }) => input.checked)
              .map(({ name }) => name);
            this.close();
            void options.onApply(next);
          }),
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** The row's chosen tags as one button, which opens the list to pick from. */
export function addAutoTagControl(
  setting: Setting,
  options: AutoTagSettingOptions,
): void {
  const { availableTags } = options.appearance;
  let selected = new Set(options.selectedNames.map((name) => name.trim()));
  setting.settingEl.addClass("rss-dashboard-tag-row");
  const button = setting.controlEl.createEl("button", {
    cls: "rss-dashboard-tag-row-button rss-dashboard-auto-tag-button",
    attr: { type: "button", "aria-haspopup": "dialog" },
  });
  const chips = button.createSpan({ cls: "rss-dashboard-auto-tag-selected" });
  setIcon(
    button.createSpan({ cls: "rss-dashboard-tag-row-chevron" }),
    "chevron-right",
  );
  const refresh = () => {
    chips.empty();
    const shown = availableTags.filter((tag) => selected.has(tag.name));
    for (const tag of shown) addChip(chips, tag, options.appearance);
    if (shown.length === 0) chips.setText("None");
    const names = shown.map((tag) => tag.name).join(", ") || "none";
    button.setAttribute(
      "aria-label",
      `Automatic tags for ${setting.nameEl.textContent ?? ""}: ${names}`,
    );
  };
  button.disabled = availableTags.length === 0;
  button.addEventListener("click", () => {
    new AutoTagPicker(
      {
        ...options,
        onApply: async (names) => {
          if (
            names.length === selected.size &&
            names.every((name) => selected.has(name))
          )
            return;
          selected = new Set(names);
          refresh();
          await options.onApply(names);
        },
      },
      selected,
    ).open();
  });
  refresh();
}
