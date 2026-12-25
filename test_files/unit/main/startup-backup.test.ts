import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, type PluginManifest } from "obsidian";

// Record every backup snapshot any BackupService instance writes, so the test
// observes the startup snapshot regardless of which instance performs it.
const backupSnapshots = vi.hoisted(() => ({ count: 0 }));

vi.mock("../../../src/services/backup-service", () => ({
  BackupService: class BackupService {
    backUpFeedList(): Promise<void> {
      backupSnapshots.count += 1;
      return Promise.resolve();
    }
  },
}));

import RssDashboardPlugin from "../../../main";

function createManifest(): PluginManifest {
  return {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: "1.0.0",
    minAppVersion: "1.8.7",
    author: "Test",
    description: "Test plugin",
    dir: ".",
  };
}

describe("startup settings load backup", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    backupSnapshots.count = 0;
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("backs up the settings that loading normalizes and saves on a fresh plugin", async () => {
    // A fresh plugin, as Obsidian constructs it: no services initialized yet.
    const app = App.createMock();
    await app.vault.adapter.mkdir(".rss-dashboard-data");
    await app.vault.adapter.write(
      ".rss-dashboard-data/user-state.json",
      JSON.stringify({ version: 5, states: {} }),
    );
    await app.vault.adapter.mkdir(".rss-dashboard-data/feeds");
    await app.vault.adapter.write(
      ".rss-dashboard-data/feeds/shared-id.json",
      JSON.stringify({
        version: 1,
        feedId: "shared-id",
        feedUrl: "https://example.com/first.xml",
        updatedAt: 0,
        items: [],
      }),
    );
    const plugin = new RssDashboardPlugin(app, createManifest());
    // Two feeds sharing a feedId are collapsed on load, which forces a save
    // in Shard storage v2 (the writable mode at the 3.0 cutoff).
    plugin.loadData = vi.fn().mockResolvedValue({
      storageMode: "vault-shards-v2",
      autoBackup: { feedList: true, fullBackup: false, folder: "" },
      feeds: [
        {
          title: "first",
          url: "https://example.com/first.xml",
          folder: "",
          items: [],
          lastUpdated: 0,
          feedId: "shared-id",
        },
        {
          title: "second",
          url: "https://example.com/second.xml",
          folder: "",
          items: [],
          lastUpdated: 0,
          feedId: "shared-id",
        },
      ],
    });
    plugin.saveData = vi.fn().mockResolvedValue(undefined);

    await plugin.loadSettings();

    expect(plugin.saveData).toHaveBeenCalled();
    expect(backupSnapshots.count).toBe(1);
    expect(consoleError).not.toHaveBeenCalledWith(
      "[RSS Dashboard] Backup after save failed:",
      expect.anything(),
    );
  });
});
