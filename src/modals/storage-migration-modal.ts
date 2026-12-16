import { App, Notice } from "obsidian";
import { AccessibleModal } from "../utils/accessible-modal";
import type RssDashboardPlugin from "../../main";
import { MigrationBlockedError } from "../services/feed-storage-importer";
import { describeReadOnlyStorageMode } from "../utils/storage-deprecation-prompt";

/** Shown once per Obsidian session while a vault uses deprecated feed storage. */
export class StorageMigrationModal extends AccessibleModal {
  private plugin: RssDashboardPlugin;
  private errorEl: HTMLElement | null = null;
  private laterButton: HTMLButtonElement | null = null;

  constructor(app: App, plugin: RssDashboardPlugin) {
    super(app);
    this.plugin = plugin;
  }

  open(): void {
    super.open();
    this.laterButton?.focus({ preventScroll: true });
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
      text: `${modeLabel} is no longer writable in RSS Dashboard 3.0. Your articles remain readable; read marks and playback progress are temporary until you migrate or export.`,
      cls: "rss-dashboard-modal-message",
    });
    contentEl.createEl("p", {
      text: "Migration carries your current read marks, playback progress, and last-saved preferences to shard storage v2. Export carries your current read marks and last-saved preferences. Preference changes made during this session are discarded.",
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

    const laterButton = buttonContainer.createEl("button", {
      text: "Later this session",
    });
    this.laterButton = laterButton;
    laterButton.onclick = () => this.close();

    const migrateButton = buttonContainer.createEl("button", {
      text: "Migrate",
      cls: "mod-cta",
    });
    migrateButton.onclick = () => {
      void this.migrate(migrateButton, exportButton, laterButton);
    };

    const exportButton = buttonContainer.createEl("button", {
      text: "Export",
    });
    exportButton.onclick = () => {
      void this.export(exportButton, migrateButton, laterButton);
    };
  }

  onClose() {
    this.errorEl = null;
    this.laterButton = null;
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
