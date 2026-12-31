import { App } from "obsidian";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FeedStorageRepository } from "../../../src/services/feed-storage-repository";
import { getFeedShardPath } from "../../../src/services/feed-storage-shard";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type RssDashboardSettings,
} from "../../../src/types/types";

/**
 * With many feeds on a slow device, checking the feed files takes seconds. A
 * changed setting must not wait for that, or closing Obsidian loses it (#2418).
 */
function makeFeed(id: string): Feed {
  const url = `https://example.com/${id}.xml`;
  return {
    title: id,
    url,
    feedId: id,
    folder: "RSS",
    lastUpdated: 0,
    items: [
      {
        title: `${id}-1`,
        link: `https://example.com/${id}/1`,
        description: "",
        pubDate: "2026-01-01T00:00:00Z",
        guid: `${id}-1`,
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

describe("the order of a save", () => {
  let app: App;
  let repository: FeedStorageRepository;
  let settings: RssDashboardSettings;
  /** What the save did, in order, by file name. */
  let steps: string[];
  const pathOf = (id: string): string =>
    getFeedShardPath(settings.storageFolder, id);
  const save = () =>
    repository.persistSettings(settings, () => {
      steps.push("write settings");
      return Promise.resolve();
    });

  beforeEach(async () => {
    app = new App();
    repository = new FeedStorageRepository(app);
    settings = {
      ...structuredClone(DEFAULT_SETTINGS),
      storageMode: "vault-shards-v2",
      feeds: ["a", "b", "c"].map(makeFeed),
    };
    steps = [];
    await save();
    steps = [];
    const { adapter } = app.vault;
    const nameOf = (path: string): string => path.split("/").pop() ?? path;
    const read = adapter.read.bind(adapter);
    const write = adapter.write.bind(adapter);
    vi.spyOn(adapter, "read").mockImplementation((path) => {
      steps.push(`read ${nameOf(path)}`);
      return read(path);
    });
    vi.spyOn(adapter, "write").mockImplementation((path, text) => {
      steps.push(`write ${nameOf(path)}`);
      return write(path, text);
    });
  });

  it("writes a changed setting before it checks the unchanged feed files", async () => {
    settings.viewStyle = "list";

    await save();

    const settingsStep = steps.indexOf("write settings");
    expect(settingsStep).toBeGreaterThanOrEqual(0);
    for (const id of ["a", "b", "c"]) {
      expect(steps.indexOf(`read ${id}.json`)).toBeGreaterThan(settingsStep);
    }
  });

  it("still writes changed articles before the settings", async () => {
    settings.feeds[1].items[0].title = "Changed";
    settings.feeds[1].lastUpdated = 5;

    await save();

    const settingsStep = steps.indexOf("write settings");
    expect(steps.indexOf("write b.json")).toBeGreaterThanOrEqual(0);
    expect(steps.indexOf("write b.json")).toBeLessThan(settingsStep);
    expect(steps.indexOf("read a.json")).toBeGreaterThan(settingsStep);
  });

  it("keeps article marks in the feed files of Shard storage v1", async () => {
    settings.storageMode = "vault-shards";
    settings.feeds[1].items[0].starred = true;

    await save();

    expect(await app.vault.adapter.read(pathOf("b"))).toContain(
      '"starred": true',
    );
  });

  it("still rebuilds a damaged feed file, and counts it", async () => {
    settings.viewStyle = "list";
    await app.vault.adapter.write(pathOf("c"), "{ damaged");

    const result = await save();

    expect(result).toMatchObject({ metadataSaved: true, shardWriteCount: 1 });
    expect(await app.vault.adapter.read(pathOf("c"))).toContain("c-1");
  });

  it("keeps the saved setting when a feed file cannot be rebuilt", async () => {
    settings.viewStyle = "list";
    await app.vault.adapter.write(pathOf("c"), "{ damaged");
    vi.spyOn(app.vault.adapter, "write").mockRejectedValue(new Error("full"));

    await expect(save()).rejects.toThrow();

    expect(steps).toContain("write settings");
  });
});
