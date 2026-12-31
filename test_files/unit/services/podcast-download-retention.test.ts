/**
 * Podcast download retention (#1915).
 *
 * The rule ages audio by the download time this device recorded and respects a
 * device-local Keep mark. Everything here drives the same module the launch
 * sweep and the Downloaded podcasts list use, so a label and a decision can
 * never disagree about a file.
 */
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { App, Platform, TFile } from "obsidian";
import {
  PODCAST_KEPT_DOWNLOADS_KEY,
  PODCAST_RETENTION_DAY_MS,
  PodcastDownloadRetention,
  PodcastKeptDownloadsStore,
  podcastDownloadCountdown,
  selectExpiredPodcastDownloads,
} from "../../../src/services/podcast-download-retention";
import { PodcastDownloadRecordStore } from "../../../src/services/podcast-download-records";
import { DEFAULT_SETTINGS, type MediaSettings } from "../../../src/types/types";

const folder = "RSS Dashboard/Saved podcasts";
const day = PODCAST_RETENTION_DAY_MS;
const now = Date.parse("2026-06-01T00:00:00.000Z");

function episodeFile(title: string): string {
  return `${folder}/Example Show/${title}.mp3`;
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

function mediaSettings(patch: Partial<MediaSettings> = {}): MediaSettings {
  return {
    ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS.media)),
    ...patch,
  } as MediaSettings;
}

interface TestDownloads {
  queueDeletePaths: Mock<(paths: readonly string[]) => number>;
  isPathDeletionPending: (path: string) => boolean;
  queued: string[];
}

function testDownloads(): TestDownloads {
  const pending = new Set<string>();
  const queued: string[] = [];
  return {
    queued,
    isPathDeletionPending: (path: string) => pending.has(path),
    queueDeletePaths: vi.fn((paths: readonly string[]) => {
      for (const path of paths) {
        pending.add(path);
        queued.push(path);
      }
      return paths.length;
    }),
  };
}

function retentionFor(
  app: App,
  options: {
    media?: MediaSettings;
    downloads?: TestDownloads;
    records?: { getDownloadedAt: (path: string) => number | null };
    kept?: PodcastKeptDownloadsStore;
    clock?: () => number;
  } = {},
): PodcastDownloadRetention {
  return new PodcastDownloadRetention({
    app,
    getFolder: () => folder,
    getMedia: () => options.media ?? mediaSettings(),
    records: options.records,
    downloads: options.downloads,
    kept: options.kept,
    now: options.clock ?? (() => now),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("podcast download countdown", () => {
  it("counts the whole days a download has left", () => {
    expect(podcastDownloadCountdown(now, 30, now)).toBe("30 days left");
    expect(podcastDownloadCountdown(now - 27 * day, 30, now)).toBe(
      "3 days left",
    );
    expect(
      podcastDownloadCountdown(now - 27 * day - 12 * 3_600_000, 30, now),
    ).toBe("2 days left");
  });

  it("says tomorrow from 24 up to 48 hours left", () => {
    expect(podcastDownloadCountdown(now - 28 * day, 30, now)).toBe(
      "2 days left",
    );
    expect(podcastDownloadCountdown(now - 28 * day - 1, 30, now)).toBe(
      "tomorrow",
    );
    expect(podcastDownloadCountdown(now - 29 * day, 30, now)).toBe("tomorrow");
  });

  it("says today inside the final 24 hours", () => {
    expect(podcastDownloadCountdown(now - 29 * day - 1, 30, now)).toBe("today");
    expect(podcastDownloadCountdown(now - 30 * day + 1, 30, now)).toBe("today");
  });

  it("counts a one-day window down without a single day left", () => {
    expect(podcastDownloadCountdown(now, 1, now)).toBe("tomorrow");
    expect(podcastDownloadCountdown(now - 1, 1, now)).toBe("today");
    expect(podcastDownloadCountdown(now - day, 1, now)).toBe("expired");
  });

  it("says expired at exactly the limit and after it", () => {
    expect(podcastDownloadCountdown(now - 30 * day, 30, now)).toBe("expired");
    expect(podcastDownloadCountdown(now - 400 * day, 30, now)).toBe("expired");
  });
});

describe("expired download selection", () => {
  const rows = [
    { path: "a.mp3", downloadedAt: now - 40 * day },
    { path: "b.mp3", downloadedAt: now - 1 * day },
  ];

  it("selects only a download this device recorded, aged at or past the limit", () => {
    expect(
      selectExpiredPodcastDownloads({
        enabled: true,
        days: 30,
        now,
        rows: [...rows, { path: "c.mp3", downloadedAt: null }],
        isKept: () => false,
        isPending: () => false,
      }),
    ).toEqual(["a.mp3"]);
  });

  it("counts exactly the limit as expired", () => {
    expect(
      selectExpiredPodcastDownloads({
        enabled: true,
        days: 30,
        now,
        rows: [{ path: "a.mp3", downloadedAt: now - 30 * day }],
        isKept: () => false,
        isPending: () => false,
      }),
    ).toEqual(["a.mp3"]);
  });

  it("selects nothing at all while retention is off", () => {
    expect(
      selectExpiredPodcastDownloads({
        enabled: false,
        days: 30,
        now,
        rows,
        isKept: () => false,
        isPending: () => false,
      }),
    ).toEqual([]);
  });

  it("never selects a kept file or one already queued", () => {
    expect(
      selectExpiredPodcastDownloads({
        enabled: true,
        days: 30,
        now,
        rows,
        isKept: (path) => path === "a.mp3",
        isPending: (_path) => false,
      }),
    ).toEqual([]);
    expect(
      selectExpiredPodcastDownloads({
        enabled: true,
        days: 30,
        now,
        rows,
        isKept: () => false,
        isPending: (path) => path === "a.mp3",
      }),
    ).toEqual([]);
  });
});

describe("podcast kept downloads store", () => {
  it("remembers a kept file across instances, beside the download times", () => {
    const app = App.createMock();
    const store = new PodcastKeptDownloadsStore(app);

    expect(store.isKept("a.mp3")).toBe(false);
    expect(store.setKept("a.mp3", true)).toBe(true);

    expect(store.isKept("a.mp3")).toBe(true);
    expect(new PodcastKeptDownloadsStore(app).isKept("a.mp3")).toBe(true);
    expect(app.loadLocalStorage(PODCAST_KEPT_DOWNLOADS_KEY)).not.toBeNull();
  });

  it("matches a file however its path was written", () => {
    const app = App.createMock();
    const store = new PodcastKeptDownloadsStore(app);

    store.setKept("/Shows//a.mp3", true);

    expect(store.isKept("Shows/a.mp3")).toBe(true);
  });

  it("clears a mark and reports that nothing changed a second time", () => {
    const app = App.createMock();
    const store = new PodcastKeptDownloadsStore(app);
    store.setKept("a.mp3", true);

    expect(store.setKept("a.mp3", true)).toBe(false);
    expect(store.setKept("a.mp3", false)).toBe(true);
    expect(store.isKept("a.mp3")).toBe(false);
    expect(store.setKept("a.mp3", false)).toBe(false);
  });

  it("ignores a stored value it cannot read instead of throwing", () => {
    for (const stored of [
      "not a list",
      null,
      42,
      { version: 99, paths: ["a.mp3"] },
      { version: 1, paths: "nope" },
      { version: 1, paths: [42, "", null] },
    ]) {
      const app = App.createMock();
      app.saveLocalStorage(PODCAST_KEPT_DOWNLOADS_KEY, stored);

      expect(new PodcastKeptDownloadsStore(app).isKept("a.mp3")).toBe(false);
    }
  });
});

describe("podcast download retention", () => {
  it("finds downloads in a folder that differs from the setting only in case (#2139)", async () => {
    const app = App.createMock();
    const path = "rss dashboard/Saved Podcasts/Example Show/old episode.mp3";
    await addAudio(app, path);
    // The download service records the vault's own path for the file.
    const records = new PodcastDownloadRecordStore(app);
    records.record(path, now - 40 * day);
    const downloads = testDownloads();
    const retention = retentionFor(app, {
      media: mediaSettings({ podcastDownloadAutoDelete: true }),
      downloads,
      records,
    });

    expect(retention.sweep()).toBe(1);
    expect(downloads.queued).toEqual([path]);
  });

  it("leaves a folder that differs in case alone on desktop Linux (#2139)", async () => {
    vi.spyOn(Platform, "isLinux", "get").mockReturnValue(true);
    const app = App.createMock();
    await addAudio(app, "RSS Dashboard/Saved Podcasts/Show/old episode.mp3");
    const downloads = testDownloads();
    const retention = retentionFor(app, {
      media: mediaSettings({ podcastDownloadAutoDelete: true }),
      downloads,
      records: { getDownloadedAt: () => now - 40 * day },
    });

    expect(retention.sweep()).toBe(0);
  });

  it("leaves a recorded download in an earlier folder alone (#2430)", async () => {
    const app = App.createMock();
    const path = "Old downloads/Example Show/old episode.mp3";
    await addAudio(app, path);
    await addAudio(app, episodeFile("fresh episode"));
    const downloads = testDownloads();
    const retention = retentionFor(app, {
      media: mediaSettings({ podcastDownloadAutoDelete: true }),
      downloads,
      records: { getDownloadedAt: () => now - 40 * day },
    });

    retention.sweep();

    expect(downloads.queued).toEqual([episodeFile("fresh episode")]);
  });

  it("ages a file from this device's own download time", async () => {
    const app = App.createMock();
    const old = episodeFile("old episode");
    const fresh = episodeFile("fresh episode");
    await addAudio(app, old);
    await addAudio(app, fresh);
    const downloads = testDownloads();
    const retention = retentionFor(app, {
      media: mediaSettings({ podcastDownloadAutoDelete: true }),
      downloads,
      records: {
        getDownloadedAt: (path) =>
          path === old ? now - 40 * day : path === fresh ? now - day : null,
      },
    });

    expect(retention.sweep()).toBe(1);
    expect(downloads.queued).toEqual([old]);
  });

  it("queues through the shared pending-delete set", async () => {
    const app = App.createMock();
    const path = episodeFile("old episode");
    await addAudio(app, path);
    const downloads = testDownloads();
    const retention = retentionFor(app, {
      media: mediaSettings({
        podcastDownloadAutoDelete: true,
        podcastDownloadRetentionDays: 7,
      }),
      downloads,
      records: { getDownloadedAt: () => now - 8 * day },
    });

    retention.sweep();

    expect(downloads.queueDeletePaths).toHaveBeenCalledWith([path]);
    expect(downloads.isPathDeletionPending(path)).toBe(true);
  });

  it("does nothing while automatic deletion is off", async () => {
    const app = App.createMock();
    await addAudio(app, episodeFile("old episode"));
    const downloads = testDownloads();
    const retention = retentionFor(app, {
      media: mediaSettings({ podcastDownloadAutoDelete: false }),
      downloads,
      records: { getDownloadedAt: () => now - 400 * day },
    });

    expect(retention.sweep()).toBe(0);
    expect(downloads.queueDeletePaths).not.toHaveBeenCalled();
  });

  it("never invents an age for a file this device did not download", async () => {
    const app = App.createMock();
    await addAudio(app, episodeFile("synced in"));
    const downloads = testDownloads();
    const retention = retentionFor(app, {
      media: mediaSettings({ podcastDownloadAutoDelete: true }),
      downloads,
      // No record store at all: every row is unrecorded.
    });

    expect(retention.sweep()).toBe(0);

    const withRecords = testDownloads();
    expect(
      retentionFor(app, {
        media: mediaSettings({ podcastDownloadAutoDelete: true }),
        downloads: withRecords,
        records: { getDownloadedAt: () => null },
      }).sweep(),
    ).toBe(0);
    expect(withRecords.queueDeletePaths).not.toHaveBeenCalled();
  });

  it("leaves a kept file alone", async () => {
    const app = App.createMock();
    const path = episodeFile("kept episode");
    await addAudio(app, path);
    const downloads = testDownloads();
    const kept = new PodcastKeptDownloadsStore(app);
    kept.setKept(path, true);
    const retention = retentionFor(app, {
      media: mediaSettings({ podcastDownloadAutoDelete: true }),
      downloads,
      kept,
      records: { getDownloadedAt: () => now - 400 * day },
    });

    expect(retention.sweep()).toBe(0);
    expect(downloads.queueDeletePaths).not.toHaveBeenCalled();
    expect(retention.isKept(path)).toBe(true);
  });

  it("ignores audio outside the configured folder and files that are not audio", async () => {
    const app = App.createMock();
    await addAudio(app, "Elsewhere/Show/old episode.mp3");
    await addAudio(app, `${folder}/Example Show/notes.txt`);
    const downloads = testDownloads();
    const retention = retentionFor(app, {
      media: mediaSettings({ podcastDownloadAutoDelete: true }),
      downloads,
      records: {
        getDownloadedAt: (path) =>
          path.endsWith(".mp3") ? now - 400 * day : null,
      },
    });

    expect(retention.sweep()).toBe(0);
  });

  it("skips a path the vault index no longer knows", async () => {
    const app = App.createMock();
    await addAudio(app, episodeFile("gone soon"));
    const gone = episodeFile("gone");
    const downloads = testDownloads();
    const retention = retentionFor(app, {
      media: mediaSettings({ podcastDownloadAutoDelete: true }),
      downloads,
      records: {
        getDownloadedAt: (path) => (path === gone ? now - 400 * day : null),
      },
    });

    expect(retention.sweep()).toBe(0);
  });

  it("uses the clamped window, so a stored 0 never means delete everything", async () => {
    const app = App.createMock();
    const path = episodeFile("half a day old");
    await addAudio(app, path);
    const downloads = testDownloads();
    const retention = retentionFor(app, {
      media: mediaSettings({
        podcastDownloadAutoDelete: true,
        podcastDownloadRetentionDays: 0,
      }),
      downloads,
      // Clamped to the one-day minimum, so half a day is not yet expired.
      records: { getDownloadedAt: () => now - 12 * 3_600_000 },
    });

    expect(retention.days).toBe(1);
    expect(retention.sweep()).toBe(0);
  });

  it("reports the countdown a row shows, and nothing for an unrecorded or kept row", async () => {
    const app = App.createMock();
    const keptPath = episodeFile("kept episode");
    const kept = new PodcastKeptDownloadsStore(app);
    kept.setKept(keptPath, true);
    const retention = retentionFor(app, {
      media: mediaSettings({ podcastDownloadAutoDelete: true }),
      kept,
    });

    expect(
      retention.expiryLabel({
        path: episodeFile("old episode"),
        downloadedAt: now - 27 * day,
      }),
    ).toBe("3 days left");
    expect(
      retention.expiryLabel({
        path: episodeFile("synced in"),
        downloadedAt: null,
      }),
    ).toBeNull();
    expect(
      retention.expiryLabel({ path: keptPath, downloadedAt: now - 27 * day }),
    ).toBeNull();
  });

  it("shows no countdown while automatic deletion is off", () => {
    const retention = retentionFor(App.createMock(), {
      media: mediaSettings({ podcastDownloadAutoDelete: false }),
    });

    expect(
      retention.expiryLabel({
        path: episodeFile("old episode"),
        downloadedAt: now - 27 * day,
      }),
    ).toBeNull();
  });

  it("touches no article note and no audio embed", async () => {
    const app = App.createMock();
    const path = episodeFile("old episode");
    await addAudio(app, path);
    await addAudio(app, "Articles/.keep.md");
    const notePath = "Articles/A useful episode.md";
    // A saved article embedding the audio, exactly as the plugin writes one.
    const body = `---\ntitle: A useful episode\n---\n\n![[${path}]]\n\nTranscript.\n`;
    await app.vault.create(notePath, body);
    const downloads = testDownloads();
    const retention = retentionFor(app, {
      media: mediaSettings({ podcastDownloadAutoDelete: true }),
      downloads,
      records: {
        getDownloadedAt: (candidate) =>
          candidate === path ? now - 400 * day : null,
      },
    });

    retention.sweep();

    // Only audio inside the folder is ever a candidate, so a note is never
    // queued and an embed keeps pointing at a file that still exists.
    expect(downloads.queued).toEqual([path]);
    expect(downloads.queued.some((queued) => queued.endsWith(".md"))).toBe(
      false,
    );
    const note = app.vault.getAbstractFileByPath(notePath);
    expect(note).not.toBeNull();
    expect(await app.vault.read(note as unknown as TFile)).toBe(body);
    expect(app.vault.getAbstractFileByPath(path)).not.toBeNull();
  });
});
