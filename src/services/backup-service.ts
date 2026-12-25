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

/**
 * Where a new backup is written before it replaces the last one. The names
 * start with a dot, so Obsidian Sync does not upload the extra copy.
 */
function stagedPaths(path: string): { partial: string; ready: string } {
  const slash = path.lastIndexOf("/") + 1;
  const hidden = `${path.slice(0, slash)}.${path.slice(slash)}`;
  return { partial: `${hidden}.partial`, ready: `${hidden}.ready` };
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
   * @param {Function} options.getBundle Returns the full backup's content, or null while the data in memory is not complete and settled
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
   * @throws {Error} If the backup could not be written; the last one is kept
   */
  public async backUpEverything(): Promise<void> {
    const { autoBackup, feeds } = this.getSettings();
    if (!autoBackup?.fullBackup || feeds.length === 0) return;

    const path = await this.preparePath(FULL_BACKUP_FILE);
    if (await this.wasWrittenToday(path)) return;

    const bundle = this.getBundle();
    if (!bundle || bundle.metadata.feeds.length === 0) return;
    await this.replaceBackup(path, JSON.stringify(bundle));
  }

  private async wasWrittenToday(path: string): Promise<boolean> {
    const stat = await this.app.vault.adapter.stat(path);
    return (
      !!stat && stat.size > 0 && isSameDay(new Date(stat.mtime), new Date())
    );
  }

  /** The backup's path, after finishing a replacement that was cut short. */
  private async preparePath(fileName: string): Promise<string> {
    const { adapter } = this.app.vault;
    const folder = await ensureVaultFolder(
      this.app,
      resolveBackupFolder(this.getSettings().autoBackup.folder),
    );
    const path = `${folder}/${fileName}`;
    const { ready } = stagedPaths(path);
    if (await adapter.exists(ready)) {
      await writeVerifiedTemp(adapter, path, await adapter.read(ready));
      await adapter.remove(ready);
    }
    return path;
  }

  /**
   * Replaces a backup so that a complete copy exists at every step. The new
   * one is first written whole beside it, and stays there until the backup
   * itself holds the same text.
   *
   * The backup is written over and never moved or removed. Obsidian Sync takes
   * either for a deletion: with a new file over its size limit, it then deleted
   * the last backup on every other device (Obsidian 1.16.2).
   */
  private async replaceBackup(path: string, content: string): Promise<void> {
    const { adapter } = this.app.vault;
    const { partial, ready } = stagedPaths(path);
    await writeVerifiedTemp(adapter, partial, content);
    await adapter.rename(partial, ready);
    await writeVerifiedTemp(adapter, path, content);
    await adapter.remove(ready);
  }
}
