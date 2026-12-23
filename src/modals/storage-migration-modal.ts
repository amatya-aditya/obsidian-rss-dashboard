import { App, Notice, Setting } from "obsidian";
import { AccessibleModal } from "../utils/accessible-modal";
import type RssDashboardPlugin from "../../main";
import { MigrationBlockedError } from "../services/feed-storage-importer";
import { isHiddenFromSync } from "../services/feed-storage-shard";
import {
  defaultMigrationFolder,
  migrationFolderProblem,
  visibleMigrationFolder,
} from "../services/migration-destination";
import { addInputClearButton } from "../utils/input-clear-button";
import { describeReadOnlyStorageMode } from "../utils/storage-deprecation-prompt";

const DESTINATION_DESC_ID = "rss-dashboard-storage-migration-desc";
const DESTINATION_NOTE_ID = "rss-dashboard-storage-migration-note";
const ERROR_ID = "rss-dashboard-storage-migration-error";

/** Opened by the user's persistent Migrate action for a deprecated vault. */
const KEYBOARD_OPEN_DELAY_MS = 300;
export class StorageMigrationModal extends AccessibleModal {
  private plugin: RssDashboardPlugin;
  private errorEl: HTMLElement | null = null;
  private cancelButton: HTMLButtonElement | null = null;
  private folderInput: HTMLInputElement | null = null;
  private visibleFolderButton: HTMLButtonElement | null = null;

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

    this.renderDestination(contentEl);

    this.errorEl = contentEl.createDiv({
      cls: "rss-dashboard-modal-message rss-dashboard-storage-migration-error",
      attr: { role: "alert", id: ERROR_ID },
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
    this.folderInput = null;
    this.visibleFolderButton = null;
    this.contentEl.empty();
  }

  private renderDestination(contentEl: HTMLElement): void {
    const source = this.plugin.getMigrationSource();
    if (!source) return;

    const setting = new Setting(contentEl)
      .setName("New storage folder")
      .setDesc(
        "Migration writes your feeds and articles to this folder in your vault. Your current data is kept.",
      )
      .addText((text) => {
        text.setValue(defaultMigrationFolder(source));
        text.inputEl.setAttribute("aria-label", "New storage folder");
        text.inputEl.setAttribute(
          "aria-describedby",
          `${DESTINATION_DESC_ID} ${DESTINATION_NOTE_ID} ${ERROR_ID}`,
        );
        addInputClearButton(text.inputEl, {
          fill: true,
          label: "Clear folder",
        });
        this.folderInput = text.inputEl;
        // Once the keyboard is up and the window has shrunk, show the field.
        text.inputEl.addEventListener("focus", () => {
          window.setTimeout(() => {
            text.inputEl.scrollIntoView({ block: "center" });
          }, KEYBOARD_OPEN_DELAY_MS);
        });
      });
    setting.descEl.id = DESTINATION_DESC_ID;
    setting.settingEl.addClass("rss-dashboard-storage-migration-destination");

    // The status text stays rendered so a screen reader announces its changes.
    const note = contentEl.createDiv({
      cls: "rss-dashboard-storage-migration-note",
      attr: { role: "status", id: DESTINATION_NOTE_ID },
    });
    const visibleFolder = visibleMigrationFolder(source);
    const visibleFolderAction = contentEl.createDiv({
      cls: "rss-dashboard-storage-migration-visible",
    });
    const visibleFolderButton = visibleFolderAction.createEl("button", {
      text: `Use "${visibleFolder}"`,
    });
    this.visibleFolderButton = visibleFolderButton;

    const updateNote = () => {
      const folder = this.folderInput?.value ?? "";
      const hidden = folder.trim() !== "" && isHiddenFromSync(folder);
      note.setText(
        hidden
          ? "This folder is hidden. Many sync tools skip hidden folders, including the one built into Obsidian."
          : "",
      );
      visibleFolderAction.hidden = !hidden;
      this.folderInput?.removeAttribute("aria-invalid");
    };
    visibleFolderButton.onclick = () => {
      if (!this.folderInput) return;
      this.folderInput.value = visibleFolder;
      this.folderInput.focus();
      updateNote();
    };
    this.folderInput?.addEventListener("input", updateNote);
    updateNote();
  }

  private async migrate(
    migrateButton: HTMLButtonElement,
    exportButton: HTMLButtonElement,
    laterButton: HTMLButtonElement,
  ): Promise<void> {
    const source = this.plugin.getMigrationSource();
    const folder = this.folderInput?.value;
    if (source && folder !== undefined) {
      const problem = migrationFolderProblem(folder, source);
      if (problem) {
        this.showError(problem);
        this.folderInput?.setAttribute("aria-invalid", "true");
        this.folderInput?.focus();
        return;
      }
    }

    this.clearError();
    this.setBusy(true, migrateButton, exportButton, laterButton);
    migrateButton.setText("Migrating…");

    try {
      const newFolder = await this.plugin.backupAndMigrateStorageToV2(folder);
      if (newFolder === null) {
        this.showError(
          "Nothing was migrated, because the storage settings changed or did not load. Close this window and check the storage settings.",
        );
        this.setBusy(false, migrateButton, exportButton, laterButton);
        migrateButton.setText("Migrate");
        return;
      }
      new Notice(
        `Successfully migrated to shard storage v2 in "${newFolder}".`,
      );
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

  private clearError(): void {
    if (!this.errorEl) return;
    this.errorEl.setText("");
    this.errorEl.hidden = true;
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private setBusy(busy: boolean, ...buttons: HTMLButtonElement[]): void {
    for (const button of buttons) {
      button.disabled = busy;
    }
    if (this.folderInput) this.folderInput.disabled = busy;
    if (this.visibleFolderButton) this.visibleFolderButton.disabled = busy;
  }
}
