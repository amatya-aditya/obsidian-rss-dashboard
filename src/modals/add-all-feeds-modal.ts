import { type App, Setting } from "obsidian";
import { AccessibleModal } from "../utils/accessible-modal";

/** The folder choice that gives every topic a folder of its own. */
export const FOLDER_PER_TOPIC = ":each-topic";

const MANY_FEEDS = 40;

export interface AddAllFeedsOptions {
  count: number;
  /** Folder paths, the suggested one first. May start with FOLDER_PER_TOPIC. */
  folders: readonly string[];
  onConfirm: (folder: string) => void;
}

export class AddAllFeedsModal extends AccessibleModal {
  constructor(
    app: App,
    private readonly options: AddAllFeedsOptions,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, options } = this;
    const feeds = `${options.count} feed${options.count === 1 ? "" : "s"}`;
    let folder = options.folders[0] ?? "";
    contentEl.createEl("h2", { text: `Add ${feeds}?` });
    contentEl.createEl("p", {
      text:
        options.count > MANY_FEEDS
          ? "This is a lot of feeds. The first refresh can take a few minutes."
          : "The feeds you already have are skipped.",
    });
    new Setting(contentEl).setName("Folder").addDropdown((dropdown) => {
      for (const path of options.folders) {
        dropdown.addOption(
          path,
          path === FOLDER_PER_TOPIC ? "One for each topic" : path,
        );
      }
      dropdown.setValue(folder).onChange((value) => {
        folder = value;
      });
    });
    new Setting(contentEl)
      .addButton((button) =>
        button.setButtonText("Cancel").onClick(() => this.close()),
      )
      .addButton((button) =>
        button
          .setButtonText(`Add ${feeds}`)
          .setCta()
          .onClick(() => {
            this.close();
            options.onConfirm(folder);
          }),
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
