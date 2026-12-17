/**
 * Retention at launch (#1915).
 *
 * Obsidian may be closed for the whole window in which a download becomes old,
 * so the rule has to run when the app is ready — after the queue a previous
 * session left is finished, and before any Downloaded podcasts list is read.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { App, type PluginManifest } from "obsidian";
import RssDashboardPlugin from "../../../main";
import {
  PODCAST_RETENTION_DAY_MS,
  PodcastKeptDownloadsStore,
} from "../../../src/services/podcast-download-retention";
import { expectedPodcastAudioPath } from "../../../src/services/podcast-download-paths";
import {
  DEFAULT_SETTINGS,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { seedCompleteV2Storage } from "./seed-complete-v2-storage";

const folder = "RSS Dashboard/Saved podcasts";

const episode: FeedItem = {
  title: "A useful episode",
  link: "https://example.com/episode",
  description: "",
  pubDate: "2026-04-03T12:00:00.000Z",
  guid: "episode-42",
  feedTitle: "Example Show",
  feedUrl: "https://example.com/feed.xml",
  coverImage: "",
  mediaType: "podcast",
  audioUrl: "https://cdn.example.com/audio/episode-42.mp3",
};

function manifest(): PluginManifest {
  return {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: "2.9.0",
    minAppVersion: "1.8.7",
    author: "test",
    description: "test",
    dir: ".",
  };
}

interface LayoutTrigger {
  registerWhatsNewTriggers(): void;
}

async function addAudio(app: App, path: string): Promise<void> {
  const segments = path.split("/");
  segments.pop();
  let current = "";
  for (const segment of segments) {
    current = current ? `${current}/${segment}` : segment;
    if (!app.vault.getAbstractFileByPath(current)) {
      await app.vault.createFolder(current);
    }
  }
  const file = await app.vault.create(path, "12345678");
  file.stat.size = 8;
}

async function launched(
  media: Record<string, unknown> = {},
): Promise<{ app: App; plugin: RssDashboardPlugin }> {
  const app = App.createMock();
  const plugin = new RssDashboardPlugin(app, manifest());
  const settings = {
    ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
    media: { ...DEFAULT_SETTINGS.media, ...media },
    feeds: [],
  } as RssDashboardSettings;
  seedCompleteV2Storage(app, settings);
  plugin.loadData = vi.fn().mockResolvedValue(settings);
  plugin.saveData = vi.fn().mockResolvedValue(undefined);
  await plugin.loadSettings();
  vi.spyOn(plugin, "saveSettings").mockResolvedValue(undefined);
  return { app, plugin };
}

/** Runs the callback the plugin registers for a ready layout. */
function reachLayoutReady(app: App, plugin: RssDashboardPlugin): void {
  const trigger = plugin as unknown as LayoutTrigger;
  trigger.registerWhatsNewTriggers();
  (
    app.workspace as unknown as { triggerLayoutReady(): void }
  ).triggerLayoutReady();
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("podcast download retention at launch", () => {
  it("expires a download that grew old while Obsidian was closed", async () => {
    const { app, plugin } = await launched({
      podcastDownloadAutoDelete: true,
      podcastDownloadRetentionDays: 7,
    });
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    plugin.podcastDownloadRecords.record(
      path,
      Date.now() - 30 * PODCAST_RETENTION_DAY_MS,
    );

    reachLayoutReady(app, plugin);

    await vi.waitFor(() =>
      expect(plugin.podcastDownloadService.isPathDeletionPending(path)).toBe(
        true,
      ),
    );
    // Queued, not trashed: the file is still on disk with its own Undo.
    expect(app.vault.getAbstractFileByPath(path)).not.toBeNull();
  });

  it("finishes the carried-over deletion queue before it ages anything", async () => {
    const { app, plugin } = await launched({
      podcastDownloadAutoDelete: true,
      podcastDownloadRetentionDays: 7,
    });
    const order: string[] = [];
    vi.spyOn(
      plugin.podcastDownloadService,
      "flushPendingDeletions",
    ).mockImplementation(async () => {
      order.push("flush");
    });
    vi.spyOn(plugin.podcastDownloadRetention, "sweep").mockImplementation(
      () => {
        order.push("sweep");
        return 0;
      },
    );

    reachLayoutReady(app, plugin);

    await vi.waitFor(() => expect(order).toEqual(["flush", "sweep"]));
  });

  it("still ages what is old when the carried-over trash fails", async () => {
    const { app, plugin } = await launched({
      podcastDownloadAutoDelete: true,
      podcastDownloadRetentionDays: 7,
    });
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    plugin.podcastDownloadRecords.record(
      path,
      Date.now() - 30 * PODCAST_RETENTION_DAY_MS,
    );
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    vi.spyOn(
      plugin.podcastDownloadService,
      "flushPendingDeletions",
    ).mockRejectedValue(new Error("trash unavailable"));

    reachLayoutReady(app, plugin);

    await vi.waitFor(() =>
      expect(plugin.podcastDownloadService.isPathDeletionPending(path)).toBe(
        true,
      ),
    );
    expect(consoleError).toHaveBeenCalled();
  });

  it("leaves every download alone while the rule is off", async () => {
    const { app, plugin } = await launched({
      podcastDownloadAutoDelete: false,
    });
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    plugin.podcastDownloadRecords.record(
      path,
      Date.now() - 400 * PODCAST_RETENTION_DAY_MS,
    );

    reachLayoutReady(app, plugin);
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    expect(plugin.podcastDownloadService.pendingDeletePaths()).toEqual([]);
    expect(app.vault.getAbstractFileByPath(path)).not.toBeNull();
  });

  it("never ages a file this device did not download", async () => {
    const { app, plugin } = await launched({
      podcastDownloadAutoDelete: true,
      podcastDownloadRetentionDays: 7,
    });
    const recorded = expectedPodcastAudioPath(folder, episode);
    const syncedIn = `${folder}/Example Show/synced in.mp3`;
    await addAudio(app, recorded);
    await addAudio(app, syncedIn);
    plugin.podcastDownloadRecords.record(
      recorded,
      Date.now() - 30 * PODCAST_RETENTION_DAY_MS,
    );

    reachLayoutReady(app, plugin);

    await vi.waitFor(() =>
      expect(
        plugin.podcastDownloadService.isPathDeletionPending(recorded),
      ).toBe(true),
    );
    expect(plugin.podcastDownloadService.isPathDeletionPending(syncedIn)).toBe(
      false,
    );
  });

  it("leaves a kept download on disk at launch", async () => {
    const { app, plugin } = await launched({
      podcastDownloadAutoDelete: true,
      podcastDownloadRetentionDays: 7,
    });
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    plugin.podcastDownloadRecords.record(
      path,
      Date.now() - 30 * PODCAST_RETENTION_DAY_MS,
    );
    new PodcastKeptDownloadsStore(app).setKept(path, true);

    reachLayoutReady(app, plugin);
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    expect(plugin.podcastDownloadService.pendingDeletePaths()).toEqual([]);
  });
});
