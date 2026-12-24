/**
 * #2247: Obsidian runs trash calls one after another, about a second each on
 * Android, so deleting every feed moves the feed folder to the trash in one
 * step instead of one file at a time.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, Platform } from "obsidian";
import { FeedStorageRepository } from "../../../src/services/feed-storage-repository";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type RssDashboardSettings,
} from "../../../src/types/types";

const FOLDER = "RSS Data/Feeds";
const saveData = () => Promise.resolve();

function makeFeed(feedId: string): Feed {
  const url = `https://example.com/${feedId}.xml`;
  return {
    title: feedId,
    url,
    folder: "",
    feedId,
    lastUpdated: 0,
    items: [
      {
        title: "Article",
        link: `https://example.com/${feedId}/1`,
        description: "",
        pubDate: "2026-01-01T00:00:00Z",
        guid: `${feedId}-1`,
        read: false,
        starred: false,
        tags: [],
        feedTitle: feedId,
        feedUrl: url,
        coverImage: "",
      },
    ],
  };
}

function settingsFor(
  feedIds: string[],
  storageFolder = FOLDER,
): RssDashboardSettings {
  const settings = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  settings.storageMode = "vault-shards-v2";
  settings.storageFolder = storageFolder;
  settings.metadataStorageFolder = "RSS Data";
  settings.feeds = feedIds.map(makeFeed);
  return settings;
}

describe("deleting every feed on a phone", () => {
  let app: App;
  let repository: FeedStorageRepository;
  let settings: RssDashboardSettings;

  const exists = (path: string) => app.vault.adapter.exists(path);
  const save = () => repository.persistSettings(settings, saveData);
  const spyOnTrash = () => vi.spyOn(app.fileManager, "trashFile");
  /** The paths handed to the trash, in order. */
  const trashed = (spy: ReturnType<typeof spyOnTrash>) =>
    spy.mock.calls.map(([file]) => file.path);

  const originalIsMobile = Platform.isMobile;

  beforeEach(async () => {
    Platform.isMobile = true;
    app = App.createMock();
    repository = new FeedStorageRepository(app);
    settings = settingsFor(["one", "two", "three"]);
    await save();
  });

  afterEach(() => {
    Platform.isMobile = originalIsMobile;
  });

  it("moves the feed folder to the trash once and leaves an empty folder", async () => {
    const trash = spyOnTrash();
    settings.feeds = [];
    const result = await save();

    expect(trashed(trash)).toEqual([FOLDER]);
    expect(result.shardDeleteCount).toBe(3);
    expect(await exists(FOLDER)).toBe(true);
    expect((await app.vault.adapter.list(FOLDER)).files).toEqual([]);
  });

  it("saves feeds that are added afterwards", async () => {
    settings.feeds = [];
    await save();
    settings.feeds = [makeFeed("one"), makeFeed("four")];
    await save();

    expect(await exists(`${FOLDER}/one.json`)).toBe(true);
    expect(await exists(`${FOLDER}/four.json`)).toBe(true);
  });

  it("keeps a file that belongs to no deleted feed", async () => {
    await app.vault.adapter.write(`${FOLDER}/notes.json`, "{}");
    settings.feeds = [];
    await save();

    expect(await exists(`${FOLDER}/notes.json`)).toBe(true);
    expect(await exists(`${FOLDER}/one.json`)).toBe(false);
    expect(await exists(`${FOLDER}/three.json`)).toBe(false);
  });

  it("keeps the folder while a feed is left", async () => {
    const trash = spyOnTrash();
    settings.feeds = settings.feeds.slice(0, 1);
    await save();

    expect(trashed(trash)).not.toContain(FOLDER);
    expect(await exists(`${FOLDER}/one.json`)).toBe(true);
    expect(await exists(`${FOLDER}/two.json`)).toBe(false);
  });

  it("removes the files one at a time when the folder cannot be trashed", async () => {
    vi.spyOn(app.fileManager, "trashFile").mockRejectedValueOnce(
      new Error("busy"),
    );
    settings.feeds = [];
    await save();

    expect((await app.vault.adapter.list(FOLDER)).files).toEqual([]);
  });

  it("removes the files one at a time when Obsidian leaves the folder in place", async () => {
    vi.spyOn(app.fileManager, "trashFile").mockResolvedValueOnce(undefined);
    settings.feeds = [];
    await save();

    expect((await app.vault.adapter.list(FOLDER)).files).toEqual([]);
  });

  it("keeps a feed that another save writes while the folder goes to the trash", async () => {
    const trashFile = app.fileManager.trashFile.bind(app.fileManager);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const started = new Promise<void>((resolve) => {
      vi.spyOn(app.fileManager, "trashFile").mockImplementation(
        async (file) => {
          resolve();
          await held;
          await trashFile(file);
        },
      );
    });
    settings.feeds = [];
    const deletion = save();
    await started;

    settings.feeds = [makeFeed("new")];
    const addition = save();
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    release();
    await Promise.all([deletion, addition]);

    expect(await exists(`${FOLDER}/new.json`)).toBe(true);
    expect(await exists(`${FOLDER}/one.json`)).toBe(false);
  });

  it("trashes the files one at a time on desktop", async () => {
    Platform.isMobile = false;
    const trash = spyOnTrash();
    settings.feeds = [];
    await save();

    expect(trashed(trash)).toEqual([
      `${FOLDER}/one.json`,
      `${FOLDER}/two.json`,
      `${FOLDER}/three.json`,
    ]);
  });

  it.each([
    ["a hidden folder", ".rss-dashboard-data/feeds"],
    ["a visible folder whose JSON files are not indexed", FOLDER],
  ])("removes the files by path in %s", async (_case, storageFolder) => {
    app = App.createMock();
    repository = new FeedStorageRepository(app);
    settings = settingsFor(["one", "two"], storageFolder);
    await save();
    // Obsidian indexes JSON files only with "Detect all file extensions" on.
    const lookUp = app.vault.getAbstractFileByPath.bind(app.vault);
    vi.spyOn(app.vault, "getAbstractFileByPath").mockImplementation((path) =>
      path.endsWith(".json") ? null : lookUp(path),
    );
    const trash = spyOnTrash();
    settings.feeds = [];
    await save();

    expect(trash).not.toHaveBeenCalled();
    expect(await exists(`${storageFolder}/one.json`)).toBe(false);
  });
});
