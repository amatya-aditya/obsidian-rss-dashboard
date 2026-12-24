/**
 * Two devices that share a vault folder through a file sync. Every shared file
 * is copied whole, as Obsidian Sync does.
 */
import { vi } from "vitest";
import { App, type PluginManifest } from "obsidian";
import RssDashboardPlugin from "../../../main";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { seedCompleteV2Storage } from "./seed-complete-v2-storage";

export const FOLDER = "Sync/rss";
export const SHARDS = `${FOLDER}/feeds`;
export const SETTLE_MS = 5000;
const MAX_ROUNDS = 12;

export interface Device {
  app: ReturnType<typeof App.createMock>;
  plugin: RssDashboardPlugin;
  files: Map<string, string>;
  /** The shared files as the last sync left them on this device. */
  synced: Map<string, string>;
  reload(path: string): void;
}

export function feed(id: string): Feed {
  const url = `https://${id}.test/feed.xml`;
  return {
    feedId: id,
    title: id,
    url,
    folder: "",
    lastUpdated: 1,
    items: [
      {
        guid: `guid-${id}`,
        title: id,
        link: `https://${id}.test/1`,
        description: "",
        pubDate: "2026-01-01T00:00:00.000Z",
        read: false,
        starred: false,
        tags: [],
        feedTitle: id,
        feedUrl: url,
        coverImage: "",
      },
    ],
  };
}

export async function startDevice(
  shared?: Map<string, string>,
  restarted?: Device,
): Promise<Device> {
  const app = restarted?.app ?? App.createMock();
  const files = (app.vault as unknown as { filesOnDisk: Map<string, string> })
    .filesOnDisk;
  const seed: RssDashboardSettings = {
    ...structuredClone(DEFAULT_SETTINGS),
    storageMode: "vault-shards-v2",
    storageFolder: SHARDS,
    metadataStorageMode: "vault-location",
    metadataStorageFolder: FOLDER,
    startupRefreshDelaySeconds: 3600,
    feeds: [feed("feed-x"), feed("feed-y")],
    folders: [],
  };
  if (restarted) {
    // Keeps its files and its device-local storage.
  } else if (shared) {
    for (const [path, content] of shared) files.set(path, content);
  } else {
    seedCompleteV2Storage(app, seed);
    const feeds = seed.feeds.map((entry) => ({ ...entry, items: undefined }));
    files.set(`${FOLDER}/data.json`, JSON.stringify({ ...seed, feeds }));
  }
  const plugin = new RssDashboardPlugin(app, {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: "2.7.0",
    minAppVersion: "1.8.7",
    author: "test",
    description: "test",
    dir: "plugins/rss-dashboard",
  } as PluginManifest);
  let pointer: unknown = {
    metadataStorageMode: "vault-location",
    metadataStorageFolder: FOLDER,
  };
  plugin.loadData = vi.fn(async () => structuredClone(pointer));
  plugin.saveData = vi.fn(async (data: unknown) => {
    pointer = structuredClone(data);
  });
  vi.spyOn(plugin, "refreshDashboardViews").mockResolvedValue(undefined);
  await plugin.loadSettings();
  const store = (
    plugin as unknown as {
      settingsStore: { scheduleMetadataReload(path: string): void };
    }
  ).settingsStore;
  return {
    app,
    plugin,
    files,
    synced: sharedFiles(files),
    reload: (path) => store.scheduleMetadataReload(path),
  };
}

export function sharedFiles(files: Map<string, string>): Map<string, string> {
  return new Map([...files].filter(([path]) => path.startsWith(`${FOLDER}/`)));
}

/** Copies what changed on one device since the last sync; returns how much. */
export async function syncFiles(from: Device, to: Device): Promise<number> {
  const now = sharedFiles(from.files);
  const changed = [...new Set([...now.keys(), ...from.synced.keys()])].filter(
    (path) => now.get(path) !== from.synced.get(path),
  );
  for (const path of changed) {
    const content = now.get(path);
    // What the other device changed itself since stays unsent.
    for (const files of [to.files, to.synced]) {
      if (content === undefined) files.delete(path);
      else files.set(path, content);
    }
    to.reload(path);
  }
  from.synced = now;
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
  return changed.length;
}

/**
 * Delivers one device's changed files, or only the one at `path`, while the
 * other's own changes stay unsent.
 */
export async function deliverOneWay(
  from: Device,
  to: Device,
  path?: string,
): Promise<void> {
  for (const [sent, content] of sharedFiles(from.files)) {
    if (path !== undefined && sent !== path) continue;
    if (content === from.synced.get(sent)) continue;
    to.files.set(sent, content);
    from.synced.set(sent, content);
    to.reload(sent);
  }
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
}

/** Syncs both ways until neither device writes; false when that never ends. */
export async function syncUntilQuiet(a: Device, b: Device): Promise<boolean> {
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const sent = await syncFiles(a, b);
    if (sent + (await syncFiles(b, a)) === 0) return true;
  }
  return false;
}

export function feedState({ plugin }: Device): string[] {
  return plugin.settings.feeds.map(
    (entry) => `${entry.title}:${entry.items.length}`,
  );
}
