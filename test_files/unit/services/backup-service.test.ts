import { App } from "obsidian";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupService } from "../../../src/services/backup-service";
import { FeedStorageRepository } from "../../../src/services/feed-storage-repository";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type PortableDataBundle,
  type RssDashboardSettings,
} from "../../../src/types/types";

const FOLDER = "rss-dashboard-backups";
const FEED_LIST = `${FOLDER}/feeds.opml.backup`;
const FULL_BACKUP = `${FOLDER}/rss-dashboard-portable-bundle.json`;

function feed(name: string): Feed {
  return {
    title: name,
    url: `https://example.com/${name}.xml`,
    folder: "",
    feedId: name,
    items: [],
    lastUpdated: 0,
  };
}

describe("BackupService", () => {
  let app: App;
  let settings: RssDashboardSettings;
  let getBundle: () => PortableDataBundle | null;
  let service: BackupService;

  const adapter = () => app.vault.adapter;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 0, 10, 9));
    app = App.createMock();
    settings = structuredClone(DEFAULT_SETTINGS);
    settings.autoBackup = { feedList: true, fullBackup: true, folder: "" };
    settings.feeds = [feed("news")];
    const repository = new FeedStorageRepository(app);
    getBundle = () => repository.buildPortableDataBundle(settings);
    service = new BackupService({
      app,
      getSettings: () => settings,
      getBundle: () => getBundle(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function files(): Promise<string[]> {
    return (await adapter().list(FOLDER)).files.sort();
  }

  async function backedUpFeedTitles(): Promise<string[]> {
    const bundle = JSON.parse(
      await adapter().read(FULL_BACKUP),
    ) as PortableDataBundle;
    return bundle.metadata.feeds.map((saved) => saved.title);
  }

  it("creates only the feed list and the full backup, outside the plugin folder", async () => {
    await service.backUpFeedList();
    await service.backUpEverything({ force: false });

    expect(await files()).toEqual([FEED_LIST, FULL_BACKUP].sort());
    expect(await adapter().read(FEED_LIST)).toContain(
      "https://example.com/news.xml",
    );
    expect(await backedUpFeedTitles()).toEqual(["news"]);
  });

  it("writes only what is turned on", async () => {
    settings.autoBackup = { feedList: false, fullBackup: false, folder: "" };
    await service.backUpFeedList();
    await service.backUpEverything({ force: true });

    expect(await adapter().exists(FOLDER)).toBe(false);
  });

  it("uses the chosen folder, and the default for one outside the vault", async () => {
    settings.autoBackup.folder = "Archive/RSS";
    await service.backUpFeedList();
    expect(await adapter().exists("Archive/RSS/feeds.opml.backup")).toBe(true);

    settings.autoBackup.folder = "../outside";
    await service.backUpFeedList();
    expect(await adapter().exists(FEED_LIST)).toBe(true);
  });

  it("keeps the existing backups while the vault has no feeds, as after a reinstall", async () => {
    await service.backUpFeedList();
    await service.backUpEverything({ force: false });
    const feedList = await adapter().read(FEED_LIST);
    settings.feeds = [];

    await service.backUpFeedList();
    await service.backUpEverything({ force: true });

    expect(await adapter().read(FEED_LIST)).toBe(feedList);
    expect(await backedUpFeedTitles()).toEqual(["news"]);
  });

  it("rewrites the feed list only when the feeds changed", async () => {
    await service.backUpFeedList();
    const write = vi.spyOn(adapter(), "write");
    vi.setSystemTime(new Date(2027, 0, 11, 9));

    await service.backUpFeedList();
    expect(write).not.toHaveBeenCalled();

    settings.feeds.push(feed("sports"));
    await service.backUpFeedList();
    expect(await adapter().read(FEED_LIST)).toContain("sports.xml");
  });

  it("writes one full backup a day, unless forced", async () => {
    await service.backUpEverything({ force: false });
    settings.feeds.push(feed("sports"));

    vi.setSystemTime(new Date(2027, 0, 10, 23));
    await service.backUpEverything({ force: false });
    expect(await backedUpFeedTitles()).toEqual(["news"]);

    await service.backUpEverything({ force: true });
    expect(await backedUpFeedTitles()).toEqual(["news", "sports"]);

    settings.feeds.push(feed("weather"));
    vi.setSystemTime(new Date(2027, 0, 11, 0, 5));
    await service.backUpEverything({ force: false });
    expect(await backedUpFeedTitles()).toEqual(["news", "sports", "weather"]);
  });

  it("keeps the last full backup while some data is not loaded", async () => {
    await service.backUpEverything({ force: false });
    getBundle = () => null;

    await service.backUpEverything({ force: true });

    expect(await backedUpFeedTitles()).toEqual(["news"]);
  });

  describe("when a replacement fails", () => {
    beforeEach(async () => {
      await service.backUpEverything({ force: false });
      settings.feeds.push(feed("sports"));
    });

    it("keeps the last backup when the new one lands incomplete", async () => {
      const write = adapter().write.bind(adapter());
      vi.spyOn(adapter(), "write").mockImplementation((path) =>
        write(path, ""),
      );

      await expect(service.backUpEverything({ force: true })).rejects.toThrow();

      expect(await backedUpFeedTitles()).toEqual(["news"]);
    });

    it("puts the last backup back when the new one cannot take its place", async () => {
      const rename = adapter().rename.bind(adapter());
      vi.spyOn(adapter(), "rename").mockImplementation((from, to) =>
        from.endsWith(".tmp")
          ? Promise.reject(new Error("locked"))
          : rename(from, to),
      );

      await expect(service.backUpEverything({ force: true })).rejects.toThrow(
        "locked",
      );

      expect(await backedUpFeedTitles()).toEqual(["news"]);
    });

    it("recovers the last backup after a crash between the two renames", async () => {
      await adapter().rename(FULL_BACKUP, `${FULL_BACKUP}.previous`);

      await service.backUpEverything({ force: false });

      expect(await backedUpFeedTitles()).toEqual(["news"]);
      expect(await files()).toEqual([FULL_BACKUP]);
    });
  });
});
