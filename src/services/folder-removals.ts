import { hashText } from "./storage-json";

/**
 * A folder's entry in the record of deletes, which it shares with the feeds
 * (#2290). A folder has no id, so its path stands in, hashed so that the record
 * keeps no names.
 */
const FOLDER_KEY_PREFIX = "folder:";

/** The folder every feed without one can name; it need not exist. */
const NO_FOLDER = "Uncategorized";

type Entry = Record<string, unknown>;

/** When a folder or feed was deleted, by its key in the record. */
export type DeletedTimes = ReadonlyMap<string, number>;

export function folderRemovalKey(path: string): string {
  return `${FOLDER_KEY_PREFIX}${hashText(path)}`;
}

/** The path hash in a folder's key, or null for the key of a feed. */
export function folderHashOf(key: string): string | null {
  return key.startsWith(FOLDER_KEY_PREFIX)
    ? key.slice(FOLDER_KEY_PREFIX.length)
    : null;
}

function isEntry(value: unknown): value is Entry {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function createdAtOf(folder: Entry): number {
  const { createdAt } = folder;
  return typeof createdAt === "number" && Number.isFinite(createdAt)
    ? createdAt
    : 0;
}

/** Each folder's key in the record, with the time the folder was made. */
export function folderCreationTimes(
  folders: unknown,
  parent = "",
  times = new Map<string, number>(),
): Map<string, number> {
  if (!Array.isArray(folders)) return times;
  for (const folder of folders as unknown[]) {
    if (!isEntry(folder) || typeof folder.name !== "string") continue;
    const path = `${parent}${folder.name}`;
    const key = folderRemovalKey(path);
    times.set(key, Math.max(createdAtOf(folder), times.get(key) ?? 0));
    folderCreationTimes(folder.subfolders, `${path}/`, times);
  }
  return times;
}

/** The tree without its deleted folders and all that is in them. */
function pruneFolders(
  folders: readonly unknown[],
  deleted: DeletedTimes,
  parent = "",
): unknown[] {
  let changed = false;
  const kept: unknown[] = [];
  for (const folder of folders) {
    if (!isEntry(folder) || typeof folder.name !== "string") {
      kept.push(folder);
      continue;
    }
    const path = `${parent}${folder.name}`;
    const deletedAt = deleted.get(folderRemovalKey(path));
    // A folder made after the delete is another one with the same name.
    if (deletedAt !== undefined && createdAtOf(folder) <= deletedAt) {
      changed = true;
      continue;
    }
    const subfolders = Array.isArray(folder.subfolders)
      ? pruneFolders(folder.subfolders as unknown[], deleted, `${path}/`)
      : folder.subfolders;
    if (subfolders === folder.subfolders) {
      kept.push(folder);
    } else {
      changed = true;
      kept.push({ ...folder, subfolders });
    }
  }
  return changed ? kept : (folders as unknown[]);
}

/** Whether a path that `folders` lacks is gone because it was deleted. */
export function isDeletedFolderPath(
  path: string,
  folders: unknown,
  deleted: DeletedTimes,
): boolean {
  if (path === "" || path === NO_FOLDER || deleted.size === 0) return false;
  const existing = folderCreationTimes(folders);
  if (existing.has(folderRemovalKey(path))) return false;
  const parts = path.split("/");
  return parts.some((_part, index) => {
    const key = folderRemovalKey(parts.slice(0, index + 1).join("/"));
    return deleted.has(key) && !existing.has(key);
  });
}

/** The settings with only the lists that a deleted folder can be in. */
interface FolderLists {
  folders?: unknown;
  feeds?: unknown;
}

/**
 * Takes deleted folders out of `lists`, and moves the feeds that still name one
 * to the top level: nobody deleted those feeds. When a side in `others` has the
 * feed in a folder that exists, as after a rename, the feed goes there instead.
 * Returns only the lists that changed; the given ones are left as they are.
 */
export function withoutDeletedFolders(
  lists: FolderLists,
  deleted: DeletedTimes,
  others: readonly FolderLists[] = [],
): { folders?: unknown[]; feeds?: unknown[] } {
  const changes: { folders?: unknown[]; feeds?: unknown[] } = {};
  if (deleted.size === 0 || !Array.isArray(lists.folders)) return changes;
  const folders = pruneFolders(lists.folders as unknown[], deleted);
  if (folders !== lists.folders) changes.folders = folders;
  if (!Array.isArray(lists.feeds)) return changes;

  const existing = folderCreationTimes(folders);
  const folderElsewhere = (feedId: unknown): string => {
    if (typeof feedId !== "string") return "";
    for (const { feeds } of others) {
      if (!Array.isArray(feeds)) continue;
      const feed = (feeds as unknown[]).find(
        (entry): entry is Entry => isEntry(entry) && entry.feedId === feedId,
      );
      const folder = feed?.folder;
      if (typeof folder !== "string") continue;
      if (existing.has(folderRemovalKey(folder))) return folder;
    }
    return "";
  };
  let didMove = false;
  const feeds = (lists.feeds as unknown[]).map((feed) => {
    if (!isEntry(feed) || typeof feed.folder !== "string") return feed;
    if (!isDeletedFolderPath(feed.folder, folders, deleted)) return feed;
    didMove = true;
    return { ...feed, folder: folderElsewhere(feed.feedId) };
  });
  if (didMove) changes.feeds = feeds;
  return changes;
}
