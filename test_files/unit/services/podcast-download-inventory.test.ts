import { describe, expect, it } from "vitest";
import type { FeedItem } from "../../../src/types/types";
import {
  PODCAST_AUDIO_EXTENSIONS,
  PODCAST_DOWNLOAD_INITIAL_ROWS,
  buildPodcastDownloadInventory,
  formatDownloadDate,
  isPodcastAudioPath,
  podcastDownloadTitle,
  type PodcastInventoryFile,
} from "../../../src/services/podcast-download-inventory";
import { expectedPodcastAudioPath } from "../../../src/services/podcast-download-paths";
import { legacyExpectedPodcastAudioPath } from "../../../src/services/podcast-download-paths";
import {
  PODCAST_RETENTION_DAY_MS,
  selectExpiredPodcastDownloads,
} from "../../../src/services/podcast-download-retention";

const folder = "RSS Dashboard/Saved podcasts";

function episode(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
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
    ...overrides,
  };
}

function file(path: string, size = 100): PodcastInventoryFile {
  return { path, size };
}

const knownEpisode = episode();
const knownPath = expectedPodcastAudioPath(folder, knownEpisode);

describe("podcast download inventory - files", () => {
  it("keeps a recognized audio URL suffix ahead of the enclosure MIME type", () => {
    const path = expectedPodcastAudioPath(
      folder,
      episode({
        audioUrl: "https://cdn.example.com/episode.m4a",
        enclosure: {
          url: "https://cdn.example.com/episode.m4a",
          type: "audio/mpeg",
          length: "1024",
        },
      }),
    );

    expect(path).toMatch(/\.m4a$/);
  });

  it("lists the resolved audio path when the enclosure URL is a non-audio endpoint", () => {
    const item = episode({
      audioUrl: "https://cdn.example.com/episode.php",
      enclosure: {
        url: "https://cdn.example.com/episode.php",
        type: "audio/mpeg",
        length: "1024",
      },
    });
    const path = expectedPodcastAudioPath(folder, item);
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: [file(path)],
      episodes: [item],
      downloadedAt: () => 1_767_000_000_000,
    });

    expect(path).toMatch(/\.mp3$/);
    expect(inventory.groups.flatMap((group) => group.rows)).toMatchObject([
      {
        path,
        title: item.title,
        episode: item,
        downloadedAt: 1_767_000_000_000,
      },
    ]);
  });

  it("uses the audio fallback when neither endpoint nor MIME type is supported", () => {
    const path = expectedPodcastAudioPath(
      folder,
      episode({
        audioUrl: "https://cdn.example.com/episode.php",
        enclosure: {
          url: "https://cdn.example.com/episode.php",
          type: "application/octet-stream",
          length: "1024",
        },
      }),
    );

    expect(path).toMatch(/\.audio$/);
  });

  it("lists an existing legacy path when its episode is still known", () => {
    const item = episode({
      audioUrl: "https://cdn.example.com/episode.php",
      enclosure: {
        url: "https://cdn.example.com/episode.php",
        type: "audio/mpeg",
        length: "1024",
      },
    });
    const path = legacyExpectedPodcastAudioPath(folder, item);
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: [file(path)],
      episodes: [item],
    });

    expect(path).toMatch(/\.php$/);
    expect(inventory.groups.flatMap((group) => group.rows)).toMatchObject([
      { path, title: item.title, episode: item, downloadedAt: null },
    ]);
  });

  it("lists recorded legacy paths but ignores unrelated endpoint files", () => {
    const recordedPath = `${folder}/Renamed Show/Old episode.php`;
    const unrelatedPath = `${folder}/Show/scraper-cache.php`;
    const downloadedAt = 1_767_000_000_000;
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: [file(recordedPath), file(unrelatedPath)],
      episodes: [],
      downloadedAt: (path) => (path === recordedPath ? downloadedAt : null),
    });

    expect(inventory.groups.flatMap((group) => group.rows)).toMatchObject([
      { path: recordedPath, downloadedAt },
    ]);
  });

  it("makes the actual resolved path retention-eligible at the exact age limit", () => {
    const item = episode({
      audioUrl: "https://cdn.example.com/episode.php",
      enclosure: {
        url: "https://cdn.example.com/episode.php",
        type: "audio/mpeg",
        length: "1024",
      },
    });
    const path = expectedPodcastAudioPath(folder, item);
    const downloadedAt = 1_767_000_000_000;
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: [file(path)],
      episodes: [item],
      downloadedAt: (candidate) => (candidate === path ? downloadedAt : null),
    });
    const rows = inventory.groups.flatMap((group) => group.rows);
    const sweepInput = {
      enabled: true,
      days: 30,
      now: downloadedAt + 30 * PODCAST_RETENTION_DAY_MS,
      rows,
      isKept: () => false,
      isPending: () => false,
    };

    expect(selectExpiredPodcastDownloads(sweepInput)).toEqual([path]);
    expect(
      selectExpiredPodcastDownloads({ ...sweepInput, now: sweepInput.now - 1 }),
    ).toEqual([]);
  });

  it("lists only audio files inside the configured folder", () => {
    expect(
      buildPodcastDownloadInventory({
        folder,
        files: [
          file(`${folder}/Example Show/a.mp3`),
          file(`${folder}/Example Show/b.M4A`),
          file(`${folder}/Example Show/c.audio`),
          file(`${folder}/Example Show/cover.jpg`),
          file(`${folder}/Example Show/.d.podcast-partial`),
          file(`${folder}/Example Show/notes.md`),
          file("Elsewhere/Example Show/d.mp3"),
          file(`Other folder/e.mp3`),
        ],
        episodes: [],
      }).fileCount,
    ).toBe(3);
  });

  it("recognises every extension the downloader can write", () => {
    for (const extension of PODCAST_AUDIO_EXTENSIONS) {
      expect(isPodcastAudioPath(`Shows/x.${extension}`)).toBe(true);
      expect(isPodcastAudioPath(`Shows/x.${extension.toUpperCase()}`)).toBe(
        true,
      );
    }
    expect(isPodcastAudioPath("Shows/x.txt")).toBe(false);
    expect(isPodcastAudioPath("Shows/x.podcast-partial")).toBe(false);
    expect(isPodcastAudioPath("Shows/no-extension")).toBe(false);
  });

  it("matches the configured folder regardless of surrounding slashes", () => {
    const inventory = buildPodcastDownloadInventory({
      folder: `/${folder}/`,
      files: [file(`${folder}/Example Show/a.mp3`), file(`${folder}/root.mp3`)],
      episodes: [],
    });

    expect(inventory.fileCount).toBe(2);
    expect(inventory.groups.map((group) => group.label)).toEqual([
      "Example Show",
      "Saved podcasts",
    ]);
  });
});

describe("podcast download inventory - grouping", () => {
  it("groups by the first folder below the configured folder, last the loose files", () => {
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: [
        file(`${folder}/Zeta Show/z.mp3`),
        file(`${folder}/Alpha Show/nested/a.mp3`),
        file(`${folder}/loose.mp3`),
        file(`${folder}/Alpha Show/b.mp3`),
      ],
      episodes: [],
    });

    expect(inventory.groups.map((group) => group.label)).toEqual([
      "Alpha Show",
      "Zeta Show",
      "Saved podcasts",
    ]);
    expect(inventory.groups[0].fileCount).toBe(2);
    expect(inventory.groups[2].fileCount).toBe(1);
  });

  it("totals each group and the whole folder", () => {
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: [
        file(`${folder}/Show One/a.mp3`, 1000),
        file(`${folder}/Show One/b.mp3`, 2500),
        file(`${folder}/Show Two/c.mp3`, 500),
      ],
      episodes: [],
    });

    expect(inventory.groups[0]).toMatchObject({
      label: "Show One",
      fileCount: 2,
      totalSize: 3500,
    });
    expect(inventory.groups[1]).toMatchObject({
      label: "Show Two",
      fileCount: 1,
      totalSize: 500,
    });
    expect(inventory).toMatchObject({ fileCount: 3, totalSize: 4000 });
  });
});

describe("podcast download inventory - titles", () => {
  it("uses the episode's title when the file is at its expected path", () => {
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: [file(knownPath)],
      episodes: [knownEpisode],
    });

    expect(inventory.groups[0].rows[0]).toMatchObject({
      path: knownPath,
      title: "A useful episode",
      episode: knownEpisode,
    });
  });

  it("falls back to the filename without a download's dated suffix", () => {
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: [
        file(
          `${folder}/Old Show/Retired episode - 2025-01-02-k3j4h5g6f7d8.mp3`,
        ),
        file(`${folder}/Old Show/No date but hashed-abc123def456.mp3`),
        file(`${folder}/Old Show/holiday-special.mp3`),
        file(`${folder}/Old Show/My Great Episode.mp3`),
      ],
      episodes: [],
    });

    expect(inventory.groups[0].rows.map((row) => row.title)).toEqual([
      "Retired episode",
      "holiday-special",
      "My Great Episode",
      "No date but hashed-abc123def456",
    ]);
  });

  it("keeps every hyphenated name that only looks like a hash suffix", () => {
    for (const name of [
      "this-is-episode",
      "Interview-transcript",
      "deep-dive-analysis",
      "notes-20260403",
      "my-episode-recording",
    ]) {
      expect(podcastDownloadTitle(`${folder}/Show/${name}.mp3`)).toBe(name);
    }
    expect(
      podcastDownloadTitle(`${folder}/Show/show - 2026-04-03-abc.mp3`),
    ).toBe("show");
  });

  it("ignores a file whose suffix strip leaves nothing", () => {
    expect(podcastDownloadTitle(`${folder}/Show/ - 2026-04-03-abc.mp3`)).toBe(
      " - 2026-04-03-abc",
    );
  });
});

describe("podcast download inventory - order and records", () => {
  it("orders episodes newest first by the filename date, undated by name last", () => {
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: [
        file(`${folder}/Show/Older - 2025-01-01-aaaaaaaa.mp3`),
        file(`${folder}/Show/Newer - 2026-05-06-bbbbbbbb.mp3`),
        file(`${folder}/Show/zulu.mp3`),
        file(`${folder}/Show/alpha.mp3`),
      ],
      episodes: [],
    });

    expect(inventory.groups[0].rows.map((row) => row.title)).toEqual([
      "Newer",
      "Older",
      "alpha",
      "zulu",
    ]);
  });

  it("carries the recorded download time when this device has one", () => {
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: [file(knownPath), file(`${folder}/Show/other.mp3`)],
      episodes: [knownEpisode],
      downloadedAt: (path) => (path === knownPath ? 1_767_000_000_000 : null),
    });

    const rows = inventory.groups.flatMap((group) => group.rows);
    expect(rows.find((row) => row.path === knownPath)?.downloadedAt).toBe(
      1_767_000_000_000,
    );
    expect(rows.find((row) => row.path !== knownPath)?.downloadedAt).toBeNull();
  });

  it("caps a rendered group without capping its totals", () => {
    const files = Array.from(
      { length: PODCAST_DOWNLOAD_INITIAL_ROWS + 5 },
      (_, index) =>
        file(
          `${folder}/Show/episode-${String(index).padStart(3, "0")}.mp3`,
          10,
        ),
    );

    const inventory = buildPodcastDownloadInventory({
      folder,
      files,
      episodes: [],
    });

    expect(inventory.groups[0].rows).toHaveLength(
      PODCAST_DOWNLOAD_INITIAL_ROWS + 5,
    );
    expect(inventory.groups[0].fileCount).toBe(
      PODCAST_DOWNLOAD_INITIAL_ROWS + 5,
    );
    expect(inventory.groups[0].totalSize).toBe(
      (PODCAST_DOWNLOAD_INITIAL_ROWS + 5) * 10,
    );
  });
});

describe("podcast download inventory - row dates", () => {
  it("takes the date from the filename when it carries one", () => {
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: [file(`${folder}/Show/Episode - 2026-04-03-abcdef123456.mp3`)],
      episodes: [],
    });

    expect(inventory.groups[0].rows[0].date).toBe(
      Date.parse("2026-04-03T00:00:00.000Z"),
    );
    expect(formatDownloadDate(inventory.groups[0].rows[0].date)).toBe("Apr 3");
  });

  it("falls back to the matched episode's publication date", () => {
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: [file(knownPath)],
      episodes: [knownEpisode],
    });

    expect(formatDownloadDate(inventory.groups[0].rows[0].date)).toBe("Apr 3");
  });

  it("leaves the date unknown rather than guessing one", () => {
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: [file(`${folder}/Show/my recording.mp3`)],
      episodes: [],
    });

    expect(inventory.groups[0].rows[0].date).toBeNull();
    expect(formatDownloadDate(null)).toBe("");
  });

  it("orders by whichever date a row has", () => {
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: [
        file(`${folder}/Example Show/Undated.mp3`),
        file(knownPath),
        file(`${folder}/Example Show/Older - 2025-01-01-abcdef123456.mp3`),
      ],
      episodes: [knownEpisode],
    });

    expect(inventory.groups[0].rows.map((row) => row.title)).toEqual([
      "A useful episode",
      "Older",
      "Undated",
    ]);
  });
});

describe("downloads outside the audio folder (#2430)", () => {
  const files = [
    { path: "Old audio/Show/Mine - 2026-04-03-abc.mp3", size: 5 },
    { path: "Old audio/Show/Theirs - 2026-04-03-def.mp3", size: 7 },
  ];
  const downloadedAt = (path: string) => (path.includes("Mine") ? 1000 : null);

  it("lists only the files this device downloaded, when asked", () => {
    const inventory = buildPodcastDownloadInventory({
      folder: "New audio",
      files,
      episodes: [],
      downloadedAt,
      includeRecordedElsewhere: true,
    });
    expect(inventory.groups.map((group) => group.directory)).toEqual(["Show"]);
    expect(inventory.groups[0].rows).toEqual([
      expect.objectContaining({ path: files[0].path, inFolder: false }),
    ]);
  });

  it("leaves them out by default, so cleanup never deletes them", () => {
    const inventory = buildPodcastDownloadInventory({
      folder: "New audio",
      files,
      episodes: [],
      downloadedAt,
    });
    expect(inventory.fileCount).toBe(0);
  });
});
