import { App, Setting } from "obsidian";
import {
  addTagColorEditor,
  addTagColorTabs,
} from "../components/tag-color-editor";
import { AccessibleModal } from "../utils/accessible-modal";
import { applyTagAppearance, type TagAppearance } from "../utils/tag-colors";

export interface DefaultTagColorsModalOptions {
  colors: TagAppearance;
  /** The color the person asked to change. */
  active: "Background" | "Text";
  onSave: (colors: TagAppearance) => void;
}

/** Changes the colors that new tags start with. */
export class DefaultTagColorsModal extends AccessibleModal {
  constructor(
    app: App,
    private readonly opts: DefaultTagColorsModalOptions,
  ) {
    super(app);
  }

  onOpen() {
    const { colors, active, onSave } = this.opts;
    const { contentEl } = this;
    this.modalEl.addClass("rss-dashboard-tag-dialog");

    const preview = new Setting(contentEl)
      .setName("Colors of new tags")
      .setHeading()
      .controlEl.createSpan({
        cls: "rss-dashboard-tag-badge rss-dashboard-tag-modal-preview",
        text: "Tag",
      });
    const form = contentEl.createDiv({ cls: "rss-dashboard-tag-modal-form" });
    const sections = addTagColorTabs(form, active);
    let updatePreview = (): void => {};
    const background = addTagColorEditor(sections.background, {
      label: "Background",
      color: colors.background,
      onEdit: () => updatePreview(),
    });
    const text = addTagColorEditor(sections.text, {
      label: "Text",
      color: colors.text,
      onEdit: () => updatePreview(),
    });
    const read = (): TagAppearance => ({
      background: background.value(),
      text: text.value(),
    });
    updatePreview = () => {
      const { background: color, text: textColor } = read();
      applyTagAppearance(
        preview,
        { name: "Tag", color, textColor },
        { availableTags: [] },
      );
    };
    updatePreview();

    const footer = form.createDiv({ cls: "rss-dashboard-modal-buttons" });
    footer
      .createEl("button", { text: "Cancel" })
      .addEventListener("click", () => this.close());
    footer
      .createEl("button", {
        text: "Save",
        cls: "rss-dashboard-primary-button",
      })
      .addEventListener("click", () => {
        const next = read();
        this.close();
        onSave(next);
      });
  }

  onClose() {
    this.contentEl.empty();
  }
}
