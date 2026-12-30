import { normalizePath, type App } from "obsidian";
import { folderCaseKey, vaultFileExists } from "../utils/vault-files";
import type { StorageLocationMove } from "./import-confirmation-model";
import { resolveMetadataFolder } from "./metadata-location";

/** A `data.json` that a change of metadata location would replace. */
export interface ExistingFeedList {
  folder: string;
  /** The number of feeds it lists, or null when it cannot be read. */
  feedCount: number | null;
}

export function feedCountLabel(count: number): string {
  return `${count} feed${count === 1 ? "" : "s"}`;
}

/** Whether two metadata locations are one folder, only written differently. */
export function isSameMetadataFolder(a: string, b: string): boolean {
  const key = (value: string): string =>
    folderCaseKey(normalizePath(`${resolveMetadataFolder(value)}/data.json`));
  return key(a) === key(b);
}

/**
 * The `data.json` already in a metadata location, such as the one an earlier
 * install left there (#2399), or null when there is none.
 */
export async function findExistingFeedList(
  app: App,
  location: string,
): Promise<ExistingFeedList | null> {
  const folder = resolveMetadataFolder(location);
  const path = `${folder}/data.json`;
  if (!(await vaultFileExists(app, path))) return null;
  try {
    const data = JSON.parse(await app.vault.adapter.read(path)) as {
      feeds?: unknown;
    } | null;
    return {
      folder,
      feedCount: Array.isArray(data?.feeds) ? data.feeds.length : null,
    };
  } catch {
    return { folder, feedCount: null };
  }
}

/** The list an import would replace by moving `data.json`, if any (#2403). */
export async function findListReplacedByMove(
  app: App,
  move: StorageLocationMove | null | undefined,
): Promise<ExistingFeedList | null> {
  if (move?.after.mode !== "vault-location") return null;
  const { before, after } = move;
  if (
    before.mode === "vault-location" &&
    isSameMetadataFolder(before.folder, after.folder)
  ) {
    return null;
  }
  return findExistingFeedList(app, after.folder);
}

export function describeExistingFeedList(list: ExistingFeedList): string {
  const { folder, feedCount } = list;
  return feedCount === null
    ? `${folder} already has a data.json that could not be read.`
    : `${folder} already has a data.json with ${feedCountLabel(feedCount)}.`;
}
