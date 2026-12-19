import { App, Setting } from "obsidian";
import { AccessibleModal } from "../../utils/accessible-modal";
import type { RepairPreview } from "../../services/feed-storage-repository";
import { settingsUiCompatibility } from "../settings-ui-compat";

export type MetadataCleanupAction = "keep" | "delete";

export type MetadataLocationClearAction = "cancel" | "move-to-trash";

export interface MetadataCleanupOptions {
  previousLocationLabel: string;
}

export interface MetadataLocationClearOptions {
  currentLocationLabel: string;
}

export class MetadataCleanupModal extends AccessibleModal {
  private readonly previousLocationLabel: string;
  private action: MetadataCleanupAction = "keep";
  private resolvePromise: ((value: MetadataCleanupAction) => void) | null =
    null;

  constructor(app: App, options: MetadataCleanupOptions) {
    super(app);
    this.previousLocationLabel = options.previousLocationLabel;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();

    this.modalEl.addClass("rss-dashboard-modal");
    this.modalEl.addClass("rss-dashboard-modal-container");

    contentEl.createEl("h2", { text: "Delete previous metadata copy?" });
    contentEl.createEl("p", {
      text: "Metadata location change completed successfully.",
    });
    contentEl.createEl("p", {
      text: `Previous data files still exist in: ${this.previousLocationLabel}`,
    });
    contentEl.createEl("p", {
      text: "Do you want to delete the previous files, or keep them as a backup?",
    });

    const buttonsSetting = new Setting(contentEl);
    buttonsSetting.controlEl.addClass("rss-dashboard-modal-buttons");
    buttonsSetting
      .addButton((btn) =>
        btn.setButtonText("Keep previous copy").onClick(() => {
          this.action = "keep";
          this.close();
        }),
      )
      .addButton((btn) => {
        btn.setButtonText("Delete previous copy");
        settingsUiCompatibility.markDestructive(btn);
        btn.onClick(() => {
          this.action = "delete";
          this.close();
        });
      });
  }

  onClose(): void {
    const { contentEl } = this;
    contentEl.empty();
    this.resolvePromise?.(this.action);
  }

  waitForClose(): Promise<MetadataCleanupAction> {
    return new Promise((resolve) => {
      this.resolvePromise = resolve;
    });
  }
}

/**
 * Confirms clearing the Metadata location. Clearing it moves the vault
 * `data.json` to the trash, so this asks before anything is moved.
 */
export class MetadataLocationClearModal extends AccessibleModal {
  private readonly currentLocationLabel: string;
  private action: MetadataLocationClearAction = "cancel";
  private resolvePromise:
    ((value: MetadataLocationClearAction) => void) | null = null;

  constructor(app: App, options: MetadataLocationClearOptions) {
    super(app);
    this.currentLocationLabel = options.currentLocationLabel;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();

    this.modalEl.addClass("rss-dashboard-modal");
    this.modalEl.addClass("rss-dashboard-modal-container");

    contentEl.createEl("h2", { text: "Move metadata data.json to the trash?" });
    contentEl.createEl("p", {
      text: `Clearing the Metadata location returns metadata to the plugin folder. The data.json in ${this.currentLocationLabel} is moved to the trash.`,
    });
    contentEl.createEl("p", {
      text: "You can restore it from the trash if you need it back.",
    });

    const buttonsSetting = new Setting(contentEl);
    buttonsSetting.controlEl.addClass("rss-dashboard-modal-buttons");
    buttonsSetting
      .addButton((btn) =>
        btn.setButtonText("Cancel").onClick(() => {
          this.action = "cancel";
          this.close();
        }),
      )
      .addButton((btn) => {
        btn.setButtonText("Move to trash");
        settingsUiCompatibility.markDestructive(btn);
        btn.onClick(() => {
          this.action = "move-to-trash";
          this.close();
        });
      });
  }

  onClose(): void {
    const { contentEl } = this;
    contentEl.empty();
    this.resolvePromise?.(this.action);
  }

  waitForClose(): Promise<MetadataLocationClearAction> {
    return new Promise((resolve) => {
      this.resolvePromise = resolve;
    });
  }
}

export type RepairPreviewAction = "cancel" | "repair";

const REPAIR_PREVIEW_LIST_LIMIT = 10;

export class RepairPreviewModal extends AccessibleModal {
  private readonly preview: RepairPreview;
  private action: RepairPreviewAction = "cancel";
  private resolvePromise: ((value: RepairPreviewAction) => void) | null = null;

  constructor(app: App, preview: RepairPreview) {
    super(app);
    this.preview = preview;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();

    this.modalEl.addClass("rss-dashboard-modal");
    this.modalEl.addClass("rss-dashboard-modal-container");

    const { rewriteCount, skippedFeedTitles, shrinkingFeeds } = this.preview;
    contentEl.createEl("h2", { text: "Repair/rebuild storage?" });
    contentEl.createEl("p", {
      text: `Repair rewrites ${rewriteCount} shard files from the articles currently loaded on this device. Nothing has been changed yet.`,
    });

    if (shrinkingFeeds.length > 0) {
      contentEl.createEl("p", {
        text: "Repair would discard articles from these shards that are not loaded on this device. If they are still syncing, cancel, wait for sync to finish, and reload before repairing. Otherwise, restore the missing articles before repairing:",
      });
      this.renderList(
        shrinkingFeeds.map(
          (feed) =>
            `${feed.title}: ${feed.onDiskCount} → ${feed.afterRepairCount} articles`,
        ),
      );
    }

    if (skippedFeedTitles.length > 0) {
      contentEl.createEl("p", {
        text: `${skippedFeedTitles.length} feeds have no readable shard file and no loaded articles, so repair will leave them untouched. If this device is still syncing, cancel, wait for sync to finish, and reload the plugin.`,
      });
      this.renderList(skippedFeedTitles);
    }

    const buttonsSetting = new Setting(contentEl);
    buttonsSetting.controlEl.addClass("rss-dashboard-modal-buttons");
    buttonsSetting
      .addButton((btn) =>
        btn.setButtonText("Cancel").onClick(() => {
          this.action = "cancel";
          this.close();
        }),
      )
      .addButton((btn) => {
        btn.setButtonText(
          shrinkingFeeds.length > 0 ? "Repair anyway" : "Repair",
        );
        if (shrinkingFeeds.length > 0) {
          settingsUiCompatibility.markDestructive(btn);
        } else {
          btn.setCta();
        }
        btn.onClick(() => {
          this.action = "repair";
          this.close();
        });
      });
  }

  private renderList(lines: string[]): void {
    const list = this.contentEl.createEl("ul");
    for (const line of lines.slice(0, REPAIR_PREVIEW_LIST_LIMIT)) {
      list.createEl("li", { text: line });
    }
    const hiddenCount = lines.length - REPAIR_PREVIEW_LIST_LIMIT;
    if (hiddenCount > 0) {
      list.createEl("li", { text: `…and ${hiddenCount} more` });
    }
  }

  onClose(): void {
    const { contentEl } = this;
    contentEl.empty();
    this.resolvePromise?.(this.action);
  }

  waitForClose(): Promise<RepairPreviewAction> {
    return new Promise((resolve) => {
      this.resolvePromise = resolve;
    });
  }
}

export type UnloadedFeedsFolderChangeAction = "cancel" | "apply";

export interface UnloadedFeedsFolderChangeOptions {
  unloadedFeedCount: number;
  totalFeedCount: number;
}

/**
 * Warns before the storage folder is changed on a device that holds no
 * articles for some feeds. The folder setting reaches every synced device, so
 * the change would point them all at a folder without those articles.
 */
export class UnloadedFeedsFolderChangeModal extends AccessibleModal {
  private readonly options: UnloadedFeedsFolderChangeOptions;
  private action: UnloadedFeedsFolderChangeAction = "cancel";
  private resolvePromise:
    ((value: UnloadedFeedsFolderChangeAction) => void) | null = null;

  constructor(app: App, options: UnloadedFeedsFolderChangeOptions) {
    super(app);
    this.options = options;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();

    this.modalEl.addClass("rss-dashboard-modal");
    this.modalEl.addClass("rss-dashboard-modal-container");

    const { unloadedFeedCount, totalFeedCount } = this.options;
    contentEl.createEl("h2", { text: "Change the storage folder here?" });
    contentEl.createEl("p", {
      text: `${unloadedFeedCount} of ${totalFeedCount} feeds have not loaded their articles on this device.`,
    });
    contentEl.createEl("p", {
      text: "The storage folder setting syncs to every device, so changing it here points every device at the new folder, which will not contain the articles this device is missing. Make this change on the device where your articles appear instead.",
    });

    const buttonsSetting = new Setting(contentEl);
    buttonsSetting.controlEl.addClass("rss-dashboard-modal-buttons");
    buttonsSetting
      .addButton((btn) =>
        btn.setButtonText("Cancel").onClick(() => {
          this.action = "cancel";
          this.close();
        }),
      )
      .addButton((btn) => {
        btn.setButtonText("Change folder anyway");
        settingsUiCompatibility.markDestructive(btn);
        btn.onClick(() => {
          this.action = "apply";
          this.close();
        });
      });
  }

  onClose(): void {
    const { contentEl } = this;
    contentEl.empty();
    this.resolvePromise?.(this.action);
  }

  waitForClose(): Promise<UnloadedFeedsFolderChangeAction> {
    return new Promise((resolve) => {
      this.resolvePromise = resolve;
    });
  }
}
