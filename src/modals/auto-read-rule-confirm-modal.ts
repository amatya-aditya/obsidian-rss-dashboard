import { App, Setting } from "obsidian";
import { AccessibleModal } from "../utils/accessible-modal";

export type AutoReadRuleMode = "cancel" | "current-and-future" | "future-only";

export class AutoReadRuleConfirmModal extends AccessibleModal {
  private resolveChoice: ((choice: AutoReadRuleMode) => void) | null = null;
  private settled = false;

  constructor(
    app: App,
    private readonly unreadCount: number,
  ) {
    super(app);
  }

  public choose(): Promise<AutoReadRuleMode> {
    return new Promise((resolve) => {
      this.resolveChoice = resolve;
      this.open();
    });
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    this.modalEl.addClass("rss-dashboard-confirm-modal");
    new Setting(contentEl).setName("Mark hidden items as read?").setHeading();
    contentEl.createEl("p", {
      text: `This rule currently hides ${this.unreadCount} unread ${this.unreadCount === 1 ? "item" : "items"}. Choose which items to mark as read.`,
    });

    const buttons = contentEl.createDiv({ cls: "rss-dashboard-modal-buttons" });
    const cancel = buttons.createEl("button", { text: "Cancel" });
    cancel.addEventListener("click", () => this.finish("cancel"));
    const current = buttons.createEl("button", {
      cls: "rss-dashboard-primary-button",
      text: "Apply to current and future items",
    });
    current.addEventListener("click", () => this.finish("current-and-future"));
    const future = buttons.createEl("button", {
      text: "Only future items",
    });
    future.addEventListener("click", () => this.finish("future-only"));
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.settled) this.finish("cancel", false);
  }

  private finish(choice: AutoReadRuleMode, close = true): void {
    if (this.settled) return;
    this.settled = true;
    const resolve = this.resolveChoice;
    this.resolveChoice = null;
    resolve?.(choice);
    if (close) this.close();
  }
}
