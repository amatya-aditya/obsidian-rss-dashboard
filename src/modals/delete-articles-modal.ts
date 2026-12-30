import { type App, Setting } from "obsidian";
import { AccessibleModal } from "../utils/accessible-modal";

export interface DeleteArticlesQuestion {
  /** Such as "Delete 12 read articles in Tech?". */
  title: string;
  count: number;
  /** How many of them are starred, saved, tagged or queued. */
  keptCount: number;
}

function describeKept({ count, keptCount }: DeleteArticlesQuestion): string {
  const kinds = "starred, saved, tagged or in your queue";
  if (count === 1) return `This article is ${kinds}.`;
  return keptCount === 1
    ? `1 of them is ${kinds}.`
    : `${keptCount} of them are ${kinds}.`;
}

/** Asks before articles go that the user marked in some way, or many at once. */
export class DeleteArticlesModal extends AccessibleModal {
  constructor(
    app: App,
    private readonly question: DeleteArticlesQuestion,
    private readonly onConfirm: () => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, question } = this;
    contentEl.createEl("h2", { text: question.title });
    if (question.keptCount > 0) {
      contentEl.createEl("p", { text: describeKept(question) });
    }
    contentEl.createEl("p", {
      text: "This deletes on all your devices, and a refresh does not bring the articles back. For 30 days you can restore them in the settings of this device. Saved notes and downloads stay.",
    });
    new Setting(contentEl)
      .addButton((button) =>
        button.setButtonText("Cancel").onClick(() => this.close()),
      )
      .addButton((button) => {
        button.setButtonText("Delete").onClick(() => {
          this.close();
          this.onConfirm();
        });
        button.buttonEl.addClass("mod-warning");
      });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
