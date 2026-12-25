import type { App } from "obsidian";
import type { PortableDataBundle, RssDashboardSettings } from "../types/types";
import { writeVerifiedTemp } from "../utils/file-replace";
import { ensureVaultFolder } from "../utils/vault-files";
import { OpmlManager } from "./opml-manager";
import { resolveBackupFolder } from "./storage-defaults";

export const FEED_LIST_BACKUP_FILE = "feeds.opml.backup";
export const FULL_BACKUP_FILE = "rss-dashboard-portable-bundle.json";

function isSameDay(first: Date, second: Date): boolean {
  return first.toDateString() === second.toDateString();
}

/** The feed list without its creation time, which differs on every write. */
function withoutCreationTime(opml: string): string {
  return opml.replace(/<dateCreated>[^<]*<\/dateCreated>/, "");
}

/**
 * Writes the two automatic backups to the backup folder: the feed list and the
 * full backup. Each is one file that the next backup replaces.
 *
 * A vault without feeds is never backed up. After a reinstall or a factory
 * reset, the files already in the folder are what the user needs to restore.
 */
export class BackupService {
  private readonly app: App;
  private readonly getSettings: () => RssDashboardSettings;
  private readonly getBundle: () => PortableDataBundle | null;

  /**
   * @param {Object} options Configuration options
   * @param {App} options.app The app whose vault holds the backup folder
   * @param {Function} options.getSettings Returns the live settings
   * @param {Function} options.getBundle Returns the full backup's content, or null while some of the vault's data is not loaded
   */
  constructor(options: {
    app: App;
    getSettings: () => RssDashboardSettings;
    getBundle: () => PortableDataBundle | null;
  }) {
    this.app = options.app;
    this.getSettings = options.getSettings;
    this.getBundle = options.getBundle;
  }

  /**
   * Backs up the feed list, unless the file already lists the same feeds: a
   * rewrite would only make a synced folder upload it again.
   * @throws {Error} If the backup could not be written; the last one is kept
   */
  public async backUpFeedList(): Promise<void> {
    const { autoBackup, feeds, folders } = this.getSettings();
    if (!autoBackup?.feedList || feeds.length === 0) return;

    const { adapter } = this.app.vault;
    const path = await this.preparePath(FEED_LIST_BACKUP_FILE);
    const content = OpmlManager.generateOpml(feeds, folders);
    if (
      (await adapter.exists(path)) &&
      withoutCreationTime(await adapter.read(path)) ===
        withoutCreationTime(content)
    ) {
      return;
    }
    await this.replaceBackup(path, content);
  }

  /**
   * Backs up settings, feeds, articles and article state, at most once a day.
   * The file's own date decides, so devices that sync the folder share the one
   * backup.
   * @param {Object} options Write options
   * @param {boolean} options.force Write even when today already has a backup
   * @throws {Error} If the backup could not be written; the last one is kept
   */
  public async backUpEverything(options: { force: boolean }): Promise<void> {
    const { autoBackup, feeds } = this.getSettings();
    if (!autoBackup?.fullBackup || feeds.length === 0) return;

    const path = await this.preparePath(FULL_BACKUP_FILE);
    if (!options.force && (await this.wasWrittenToday(path))) return;

    const bundle = this.getBundle();
    if (!bundle) return;
    await this.replaceBackup(path, JSON.stringify(bundle));
  }

  private async wasWrittenToday(path: string): Promise<boolean> {
    const stat = await this.app.vault.adapter.stat(path);
    return (
      !!stat && stat.size > 0 && isSameDay(new Date(stat.mtime), new Date())
    );
  }

  /** The backup's path, after undoing a replacement that was cut short. */
  private async preparePath(fileName: string): Promise<string> {
    const { adapter } = this.app.vault;
    const folder = await ensureVaultFolder(
      this.app,
      resolveBackupFolder(this.getSettings().autoBackup.folder),
    );
    const path = `${folder}/${fileName}`;
    const previousPath = `${path}.previous`;
    if (!(await adapter.exists(path)) && (await adapter.exists(previousPath))) {
      await adapter.rename(previousPath, path);
    }
    return path;
  }

  /**
   * Replaces a backup so that a complete copy exists at every step: the last
   * one is set aside, and removed only once the new one is in place.
   */
  private async replaceBackup(path: string, content: string): Promise<void> {
    const { adapter } = this.app.vault;
    const tempPath = `${path}.tmp`;
    const previousPath = `${path}.previous`;
    await writeVerifiedTemp(adapter, tempPath, content);

    if (await adapter.exists(path)) {
      if (await adapter.exists(previousPath)) {
        await adapter.remove(previousPath);
      }
      await adapter.rename(path, previousPath);
    }
    try {
      await adapter.rename(tempPath, path);
    } catch (error) {
      if (await adapter.exists(previousPath)) {
        await adapter.rename(previousPath, path);
      }
      throw error;
    }
    if (await adapter.exists(previousPath)) {
      await adapter.remove(previousPath);
    }
  }
}
