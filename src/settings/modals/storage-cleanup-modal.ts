import { App, Setting } from "obsidian";
import { AccessibleModal } from "../../utils/accessible-modal";
import type { CleanupPlan } from "../../services/storage-cleanup";
import { settingsUiCompatibility } from "../settings-ui-compat";

export const TRASH_DESTINATION =
  "the system trash, or the vault's .trash folder if the system trash isn't available";

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** One confirmation for the whole set of files a cleanup would move. */
export class StorageCleanupModal extends AccessibleModal {
  private confirmed = false;
  private resolvePromise: ((value: boolean) => void) | null = null;

  constructor(
    app: App,
    private readonly plan: CleanupPlan,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, plan } = this;
    contentEl.empty();
    this.modalEl.addClass("rss-dashboard-modal");
    this.modalEl.addClass("rss-dashboard-modal-container");

    const count = plan.files.length;
    contentEl.createEl("h2", {
      text: `Move ${count} ${count === 1 ? "file" : "files"} to the trash?`,
    });
    contentEl.createEl("p", {
      text: `${formatBytes(plan.totalSize)} in ${plan.folder} will move to ${TRASH_DESTINATION}. You can restore them from there.`,
    });
    if (plan.skipped.length > 0) {
      contentEl.createEl("p", {
        text: `${plan.skipped.length} ${plan.skipped.length === 1 ? "file was" : "files were"} modified in the last 7 days, or couldn't be read, and will be left alone.`,
      });
    }
    if (plan.outnumbersMatched) {
      const warning = contentEl.createEl("p", {
        cls: "rss-dashboard-storage-cleanup-warning",
        text: "There are more orphan shards than matched shards. Does your feed list look complete? Shards of feeds missing from the list would be moved too.",
      });
      warning.setAttr("role", "alert");
    }
    if (plan.kind === "legacy") {
      contentEl.createEl("p", {
        text: "These may be a recovery copy kept after migrating storage. Only move them if you no longer need that copy.",
      });
    }
    contentEl.createEl("p", {
      text: "If this folder syncs, the files will also be removed from your other devices.",
    });

    const details = contentEl.createEl("details");
    details.createEl("summary", { text: `Show ${count} paths` });
    const list = details.createEl("ul");
    for (const file of plan.files) {
      list.createEl("li", { text: file.path });
    }

    const buttons = new Setting(contentEl);
    buttons.controlEl.addClass("rss-dashboard-modal-buttons");
    buttons
      .addButton((btn) =>
        btn.setButtonText("Cancel").onClick(() => {
          this.close();
        }),
      )
      .addButton((btn) => {
        btn.setButtonText("Move to trash");
        settingsUiCompatibility.markDestructive(btn);
        btn.onClick(() => {
          this.confirmed = true;
          this.close();
        });
      });
  }

  onClose(): void {
    this.contentEl.empty();
    this.resolvePromise?.(this.confirmed);
  }

  /** Opens the modal and resolves true only if the user confirms. */
  confirm(): Promise<boolean> {
    return new Promise((resolve) => {
      this.resolvePromise = resolve;
      this.open();
    });
  }
}
