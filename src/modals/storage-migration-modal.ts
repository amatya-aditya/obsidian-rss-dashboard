import { App, Notice } from "obsidian";
import { AccessibleModal } from "../utils/accessible-modal";
import type RssDashboardPlugin from "../../main";
import { MigrationBlockedError } from "../services/feed-storage-importer";
import { describeReadOnlyStorageMode } from "../utils/storage-deprecation-prompt";

/** Opened by the user's persistent Migrate action for a deprecated vault. */
export class StorageMigrationModal extends AccessibleModal {
  private plugin: RssDashboardPlugin;
  private errorEl: HTMLElement | null = null;
  private cancelButton: HTMLButtonElement | null = null;

  constructor(app: App, plugin: RssDashboardPlugin) {
    super(app);
    this.plugin = plugin;
  }

  open(): void {
    super.open();
    this.cancelButton?.focus({ preventScroll: true });
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();

    this.modalEl.addClass("rss-dashboard-modal");
    this.modalEl.addClass("rss-dashboard-modal-container");
    this.modalEl.addClass("rss-dashboard-storage-migration-modal");

    contentEl.createEl("h2", { text: "Storage is read-only" });

    const modeLabel = describeReadOnlyStorageMode(
      this.plugin.settings.storageMode,
    );
    contentEl.createEl("p", {
      text: `${modeLabel} is read-only in RSS Dashboard 3.0. You can browse articles and play saved audio. Changes made during this session are not saved.`,
      cls: "rss-dashboard-modal-message",
    });
    contentEl.createEl("p", {
      text: "Migration and export carry the last saved read marks, playback position, and preferences. Read marks and playback progress from this session are discarded. Preference changes made during this session are discarded.",
      cls: "rss-dashboard-modal-message",
    });

    this.errorEl = contentEl.createDiv({
      cls: "rss-dashboard-modal-message rss-dashboard-storage-migration-error",
      attr: { role: "alert" },
    });
    this.errorEl.hidden = true;

    const buttonContainer = contentEl.createDiv({
      cls: "rss-dashboard-modal-buttons",
    });

    const cancelButton = buttonContainer.createEl("button", {
      text: "Cancel",
    });
    this.cancelButton = cancelButton;
    cancelButton.onclick = () => this.close();

    const migrateButton = buttonContainer.createEl("button", {
      text: "Migrate",
      cls: "mod-cta",
    });
    migrateButton.onclick = () => {
      void this.migrate(migrateButton, exportButton, cancelButton);
    };

    const exportButton = buttonContainer.createEl("button", {
      text: "Export",
    });
    exportButton.onclick = () => {
      void this.export(exportButton, migrateButton, cancelButton);
    };
  }

  onClose() {
    this.errorEl = null;
    this.cancelButton = null;
    this.contentEl.empty();
  }

  private async migrate(
    migrateButton: HTMLButtonElement,
    exportButton: HTMLButtonElement,
    laterButton: HTMLButtonElement,
  ): Promise<void> {
    this.setBusy(true, migrateButton, exportButton, laterButton);
    migrateButton.setText("Migrating…");

    try {
      await this.plugin.backupAndMigrateStorageToV2();
      new Notice("Successfully migrated to shard storage v2.");
      this.close();
    } catch (error) {
      console.error("Migration failed:", error);
      this.showMigrationError(error, exportButton);
      this.setBusy(false, migrateButton, exportButton, laterButton);
      migrateButton.setText("Retry");
      exportButton.setText("Export readable data");
    }
  }

  private async export(
    exportButton: HTMLButtonElement,
    migrateButton: HTMLButtonElement,
    laterButton: HTMLButtonElement,
  ): Promise<void> {
    this.setBusy(true, exportButton, migrateButton, laterButton);
    exportButton.setText("Exporting…");

    try {
      await this.plugin.exportPortableDataBundle();
      this.close();
    } catch (error) {
      console.error("Portable data export failed:", error);
      this.showError(
        `Export failed: ${this.errorMessage(error)}. You can retry or migrate to shard storage v2.`,
      );
      this.setBusy(false, exportButton, migrateButton, laterButton);
      exportButton.setText("Export");
    }
  }

  private showMigrationError(
    error: unknown,
    exportButton: HTMLButtonElement,
  ): void {
    if (error instanceof MigrationBlockedError) {
      const affected = error.affectedFeedTitles.length
        ? ` for: ${error.affectedFeedTitles.join(", ")}`
        : "";
      this.showError(
        `Migration stopped because required source data is missing or unreadable${affected}. Make the data available and retry, or export readable data marked as incomplete.`,
      );
      exportButton.setText("Export readable data");
      return;
    }

    this.showError(
      `Migration failed: ${this.errorMessage(error)}. Resolve the problem and retry, or export readable data if the source is incomplete.`,
    );
  }

  private showError(message: string): void {
    if (!this.errorEl) return;
    this.errorEl.setText(message);
    this.errorEl.hidden = false;
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private setBusy(busy: boolean, ...buttons: HTMLButtonElement[]): void {
    for (const button of buttons) {
      button.disabled = busy;
    }
  }
}
