import { App, Setting } from "obsidian";
import { settingsUiCompatibility } from "../settings/settings-ui-compat";
import { AccessibleModal } from "../utils/accessible-modal";

export class TagDeletionConfirmationModal extends AccessibleModal {
  private confirmed = false;
  private resolvePromise: ((value: boolean) => void) | null = null;

  constructor(
    app: App,
    private readonly tagName: string,
  ) {
    super(app);
  }

  waitForClose(): Promise<boolean> {
    return new Promise((resolve) => {
      this.resolvePromise = resolve;
    });
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: "Delete tag?" });
    contentEl.createEl("p", {
      text: `"${this.tagName}" will be removed from your tags, every article using it, folder and feed auto-tag rules, media defaults, and saved tag filters.`,
    });

    new Setting(contentEl)
      .addButton((button) =>
        button.setButtonText("Cancel").onClick(() => {
          this.confirmed = false;
          this.close();
        }),
      )
      .addButton((button) => {
        settingsUiCompatibility.markDestructive(button);
        button.setButtonText("Delete");
        button.onClick(() => {
          this.confirmed = true;
          this.close();
        });
      });
  }

  onClose(): void {
    this.contentEl.empty();
    this.resolvePromise?.(this.confirmed);
    this.resolvePromise = null;
  }
}

export function confirmTagDeletion(
  app: App,
  tagName: string,
): Promise<boolean> {
  const modal = new TagDeletionConfirmationModal(app, tagName);
  const result = modal.waitForClose();
  modal.open();
  return result;
}
