import { App, Notice, Platform, Setting } from "obsidian";
import { AccessibleModal } from "../utils/accessible-modal";
import {
  applyTagAppearance,
  DEFAULT_TAG_COLOR,
  DEFAULT_TAG_TEXT_COLOR,
} from "../utils/tag-colors";
import type { RssDashboardSettings, Tag } from "../types/types";
import { updateTagInSettings } from "../utils/tag-settings";
import { addInputClearButton } from "../utils/input-clear-button";
import {
  addTagColorEditor,
  addTagColorTabs,
} from "../components/tag-color-editor";

export interface EditTagModalOptions {
  settings: Readonly<RssDashboardSettings>;
  tag: Readonly<Tag>;
  onSave?: (updatedTag: Tag) => Promise<void> | void;
  submitLabel?: string;
  /** `tag` is a draft that is not in `settings.availableTags`; Save adds it. */
  isNew?: boolean;
  /** Adds a Delete button. The dialog closes when this resolves to true. */
  onDelete?: () => Promise<boolean>;
}

interface TagAppearanceInput {
  /** The chosen color, or undefined while "Use default color" is on. */
  override: () => string | undefined;
}

const NAME_INPUT_ID = "rss-dashboard-tag-modal-name";

/** One color of the tag: "Use default color", then the shared color editor. */
function addAppearanceSection(
  section: HTMLElement,
  config: { name: "Background" | "Text"; fallback: string; saved?: string },
  onChange: () => void,
): TagAppearanceInput {
  const { name, fallback, saved } = config;
  const key = name.toLowerCase();
  const defaultLabel = section.createEl("label", {
    cls: "rss-dashboard-tag-modal-default-label",
    text: "Use default color",
  });
  const useDefault = defaultLabel.createEl("input", {
    attr: { type: "checkbox" },
    cls: `rss-dashboard-tag-modal-${key}-default`,
  });
  useDefault.checked = saved === undefined;

  // While "Use default color" is on, the editor shows the inherited color and
  // stays usable; changing it switches the override on.
  let customValue = saved ?? fallback;
  const editor = addTagColorEditor(section, {
    label: name,
    color: customValue,
    inputClass: `rss-dashboard-tag-modal-${key}-input`,
    onEdit: () => {
      useDefault.checked = false;
      customValue = editor.value();
      onChange();
    },
  });
  useDefault.addEventListener("change", () => {
    editor.setValue(useDefault.checked ? fallback : customValue);
    onChange();
  });
  return { override: () => (useDefault.checked ? undefined : editor.value()) };
}

function createNameField(
  formContainer: HTMLElement,
  tag: Readonly<Tag>,
): HTMLInputElement {
  const nameSection = formContainer.createDiv({
    cls: "rss-dashboard-tag-modal-name-section",
  });
  nameSection.createEl("label", {
    cls: "rss-dashboard-tag-modal-name-label",
    text: "Tag name",
    attr: { for: NAME_INPUT_ID },
  });
  const nameInput = nameSection.createEl("input", {
    attr: {
      id: NAME_INPUT_ID,
      type: "text",
      value: tag.name,
      placeholder: "Enter tag name",
      autocomplete: "off",
    },
    cls: "rss-dashboard-tag-modal-name-input",
  });
  nameInput.spellcheck = false;
  addInputClearButton(nameInput, { fill: true });
  return nameInput;
}

/** Creates or edits one tag. Every place that offers either opens this. */
export class EditTagModal extends AccessibleModal {
  private readonly opts: EditTagModalOptions;

  constructor(app: App, opts: EditTagModalOptions) {
    super(app);
    this.opts = opts;
  }

  onOpen() {
    const { settings, tag, isNew = false } = this.opts;
    const { contentEl } = this;
    contentEl.empty();
    this.modalEl.addClass(
      "rss-dashboard-tag-dialog",
      "rss-dashboard-edit-tag-modal",
    );

    const preview = new Setting(contentEl)
      .setName(isNew ? "New tag" : "Edit tag")
      .setHeading()
      .controlEl.createSpan({
        cls: "rss-dashboard-tag-badge rss-dashboard-tag-modal-preview",
      });
    const form = contentEl.createDiv({ cls: "rss-dashboard-tag-modal-form" });
    const nameInput = createNameField(form, tag);

    let updatePreview = (): void => {};
    const sections = addTagColorTabs(form);
    const background = addAppearanceSection(
      sections.background,
      {
        name: "Background",
        fallback: settings.defaultTagColor ?? DEFAULT_TAG_COLOR,
        saved: tag.color,
      },
      () => updatePreview(),
    );
    const text = addAppearanceSection(
      sections.text,
      {
        name: "Text",
        fallback: settings.defaultTagTextColor ?? DEFAULT_TAG_TEXT_COLOR,
        saved: tag.textColor,
      },
      () => updatePreview(),
    );
    const readColors = (): Pick<Tag, "color" | "textColor"> => ({
      color: background.override(),
      textColor: text.override(),
    });

    updatePreview = () => {
      const name = nameInput.value.trim() || tag.name || "Preview";
      preview.setText(name);
      // No saved tags here: one with the same name would override the draft.
      applyTagAppearance(
        preview,
        { name, ...readColors() },
        {
          availableTags: [],
          defaultTagColor: settings.defaultTagColor,
          defaultTagTextColor: settings.defaultTagTextColor,
        },
      );
    };
    nameInput.addEventListener("input", updatePreview);
    updatePreview();

    const save = () =>
      void this.save(nameInput.value.trim(), readColors()).catch(
        (error: unknown) => {
          console.error("[RSS Dashboard] Could not save the tag:", error);
          new Notice("Could not save the tag.");
        },
      );
    nameInput.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      save();
    });
    this.addFooter(form, save);

    // On a phone or tablet, focusing the name opens the keyboard over the
    // colors, so an edit starts without it.
    if (isNew || !Platform.isMobile) {
      window.requestAnimationFrame(() => {
        nameInput.focus();
        nameInput.select();
      });
    }
  }

  private addFooter(form: HTMLElement, save: () => void): void {
    const { isNew = false, onDelete } = this.opts;
    const { submitLabel = isNew ? "Add tag" : "Save changes" } = this.opts;
    const footer = form.createDiv({ cls: "rss-dashboard-modal-buttons" });
    if (onDelete) {
      footer
        .createEl("button", {
          text: "Delete",
          cls: "rss-dashboard-tag-modal-delete",
        })
        .addEventListener("click", () => {
          void onDelete().then((deleted) => {
            if (deleted) this.close();
          });
        });
    }
    footer
      .createEl("button", { text: "Cancel" })
      .addEventListener("click", () => this.close());
    footer
      .createEl("button", {
        text: submitLabel,
        cls: "rss-dashboard-primary-button",
      })
      .addEventListener("click", save);
  }

  private async save(
    name: string,
    colors: Pick<Tag, "color" | "textColor">,
  ): Promise<void> {
    const { settings, tag, onSave, isNew = false } = this.opts;
    if (!name) {
      new Notice("Please enter a tag name!");
      return;
    }
    const duplicate = settings.availableTags.some(
      (existingTag) =>
        existingTag !== tag &&
        existingTag.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) {
      new Notice("A tag with this name already exists!");
      return;
    }

    if (isNew) {
      const newTag: Tag = {
        name,
        ...(colors.color ? { color: colors.color } : {}),
        ...(colors.textColor ? { textColor: colors.textColor } : {}),
      };
      settings.availableTags.push(newTag);
      await onSave?.(newTag);
    } else {
      const update: Partial<Tag> = { name, ...colors };
      updateTagInSettings(settings, tag, update);
      await onSave?.({ ...tag, ...update });
    }
    this.close();
    new Notice(`Tag "${name}" ${isNew ? "added" : "updated"} successfully!`);
  }

  onClose() {
    this.contentEl.empty();
  }
}
