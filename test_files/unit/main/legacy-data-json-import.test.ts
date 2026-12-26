/**
 * The "Import legacy data.json" button in a Shard storage v2 vault (#2127),
 * driven through the real button, confirmation dialog and storage. The bundle
 * imports, which share its hold on feed updates (#2284), are here too.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { App, type PluginManifest, type WorkspaceLeaf } from "obsidian";

vi.mock("../../../src/modals/whats-new-modal", () => ({
  WhatsNewModal: class {
    open = vi.fn();
  },
}));

vi.mock("../../../src/modals/storage-migration-modal", () => ({
  StorageMigrationModal: class {
    open = vi.fn();
  },
}));

import RssDashboardPlugin from "../../../main";
import { renderImportExportSettingsSections } from "../../../src/settings/tabs/import-export-settings-sections";
import { FeedParser } from "../../../src/services/feed-parser";
import { RssDashboardView } from "../../../src/views/dashboard-view";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
} from "../../../src/types/types";
import { findFileActionButton } from "../settings/import-export-file-type";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

interface VaultAdapterStub {
  write(path: string, content: string): Promise<void>;
  read(path: string): Promise<string>;
}

const metadataFolder = ".rss-dashboard-data";
const storageFolder = `${metadataFolder}/feeds`;
const dataJsonPath = `${metadataFolder}/data.json`;
const userStatePath = `${metadataFolder}/user-state.json`;

const SUCCESS = "Data imported successfully!";
const NOT_SAVED =
  "Import failed: your data could not be saved. Nothing was changed.";
const NOT_RESTORED =
  "Import failed, and your previous data could not be fully restored. Restart Obsidian and check your feeds.";

function manifest(): PluginManifest {
  return {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: "2.7.0",
    minAppVersion: "1.8.7",
    author: "test",
    description: "test",
    dir: ".",
  };
}

function persistedFeed(feedId: string): Omit<Feed, "items"> {
  return {
    feedId,
    title: feedId,
    url: `https://example.com/${feedId}.xml`,
    folder: "RSS",
    lastUpdated: 0,
  };
}

function article(feedId: string, extra: Partial<FeedItem> = {}) {
  return {
    title: "Article",
    link: `https://example.com/${feedId}/1`,
    description: "",
    pubDate: "2026-01-01T00:00:00Z",
    guid: `${feedId}-guid`,
    feedTitle: feedId,
    feedUrl: `https://example.com/${feedId}.xml`,
    coverImage: "",
    ...extra,
  };
}

describe("imports that replace the feeds (#2127, #2284)", () => {
  let app: App;
  let plugin: RssDashboardPlugin;
  let noticeSpy: MockInstance<typeof console.debug>;

  function adapter(): VaultAdapterStub {
    return app.vault.adapter as unknown as VaultAdapterStub;
  }

  async function readJson<T>(path: string): Promise<T> {
    return JSON.parse(await adapter().read(path)) as T;
  }

  function shardPath(feedId: string): string {
    return `${storageFolder}/${feedId}.json`;
  }

  function feedIds(): Array<string | undefined> {
    return plugin.settings.feeds.map((feed) => feed.feedId);
  }

  function notices(): string[] {
    return noticeSpy.mock.calls
      .filter(([tag]) => tag === "[Stub Notice]")
      .map(([, message]) => String(message));
  }

  /** Picks `content` as the file of an import button. */
  function pick(content: unknown, buttonText = "Import legacy data.json") {
    const containerEl = document.body.createDiv();
    renderImportExportSettingsSections(containerEl, plugin);
    findFileActionButton(containerEl, buttonText)?.click();
    const input = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[type="file"]'),
    ).pop();
    if (!input) throw new Error("No file input");
    const text =
      typeof content === "string" ? content : JSON.stringify(content);
    Object.defineProperty(input, "files", {
      value: [new File([text], "data.json")],
    });
    input.dispatchEvent(new Event("change"));
  }

  async function dialogButton(label: string): Promise<HTMLButtonElement> {
    return vi.waitFor(() => {
      const found = Array.from(
        document.querySelectorAll<HTMLButtonElement>("button"),
      ).find((button) => button.textContent?.trim() === label);
      if (!found) throw new Error(`No "${label}" button`);
      return found;
    });
  }

  async function expectSuccess(): Promise<void> {
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(SUCCESS),
    );
  }

  async function expectNotice(message: string): Promise<void> {
    await vi.waitFor(() => expect(notices()).toContain(message));
    expect(document.body.textContent).not.toContain(SUCCESS);
  }

  /** Makes writes of a file (data.json) fail: the first one, or all of them. */
  function failMetadataWrites(
    times: "once" | "always",
    failingPath = dataJsonPath,
  ): void {
    const write = adapter().write.bind(adapter());
    let failed = false;
    vi.spyOn(adapter(), "write").mockImplementation(async (path, content) => {
      if (path.startsWith(failingPath) && (times === "always" || !failed)) {
        failed = true;
        throw new Error("disk full");
      }
      await write(path, content);
    });
  }

  async function loadPlugin(): Promise<void> {
    plugin = new RssDashboardPlugin(app, manifest());
    plugin.loadData = vi.fn().mockResolvedValue({
      metadataStorageMode: "vault-location",
      metadataStorageFolder: metadataFolder,
      metadataStorageSchemaVersion: 2,
    });
    plugin.saveData = vi.fn().mockResolvedValue(undefined);
    await plugin.loadSettings();
  }

  beforeEach(async () => {
    vi.restoreAllMocks();
    installObsidianDomPolyfills();
    noticeSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    app = App.createMock();

    // A Shard storage v2 vault with two feeds, each with a starred article.
    await app.vault.adapter.mkdir(storageFolder);
    await adapter().write(
      dataJsonPath,
      JSON.stringify({
        ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
        lastShownVersion: "2.7.0",
        storageMode: "vault-shards-v2",
        storageFolder,
        metadataStorageMode: "vault-location",
        metadataStorageFolder: metadataFolder,
        metadataStorageSchemaVersion: 2,
        feeds: [persistedFeed("feed-a"), persistedFeed("feed-b")],
      }),
    );
    for (const feedId of ["feed-a", "feed-b"]) {
      await adapter().write(
        shardPath(feedId),
        JSON.stringify({
          version: 1,
          feedId,
          feedUrl: `https://example.com/${feedId}.xml`,
          updatedAt: 0,
          items: [article(feedId)],
        }),
      );
    }
    await adapter().write(
      userStatePath,
      JSON.stringify({
        version: 3,
        states: {
          "feed-a:feed-a-guid": { starred: true },
          "feed-b:feed-b-guid": { starred: true },
        },
      }),
    );
    await loadPlugin();
  });

  afterEach(() => {
    document.body.replaceChildren();
  });

  it.each([
    ["Legacy JSON", { storageMode: "legacy-json" }],
    ["Shard storage v1", { storageMode: "vault-shards" }],
    [
      "another Shard storage v2 vault",
      {
        storageMode: "vault-shards-v2",
        storageFolder: "Elsewhere/feeds",
        metadataStorageMode: "vault-location",
        metadataStorageFolder: "Elsewhere",
      },
    ],
    [
      "a file that names no storage mode",
      { storageFolder: "Elsewhere/feeds", metadataStorageFolder: "Elsewhere" },
    ],
  ])(
    "saves the imported data at the vault's own storage location (%s)",
    async (_label, storage) => {
      pick({
        ...storage,
        metadataStorageSchemaVersion: 1,
        refreshInterval: 45,
        feeds: [{ ...persistedFeed("feed-new"), items: [article("feed-new")] }],
      });
      const replace = await dialogButton("Replace");
      expect(document.body.textContent).not.toContain("location changes from");
      replace.click();
      await expectSuccess();

      expect(await readJson(dataJsonPath)).toMatchObject({
        storageMode: "vault-shards-v2",
        storageFolder,
        metadataStorageMode: "vault-location",
        metadataStorageFolder: metadataFolder,
        metadataStorageSchemaVersion: 2,
        refreshInterval: 45,
        feeds: [{ feedId: "feed-new" }],
      });
      expect(await readJson(shardPath("feed-new"))).toMatchObject({
        items: [{ guid: "feed-new-guid" }],
      });
      expect(await app.vault.adapter.exists("Elsewhere")).toBe(false);
      expect(plugin.isStorageWriteBlocked).toBe(false);
      expect(notices()).toEqual([]);
    },
  );

  it("changes nothing when the user cancels", async () => {
    const before = await adapter().read(dataJsonPath);
    pick({ feeds: [] });
    (await dialogButton("Cancel")).click();
    await expectNotice("Import canceled. Nothing was changed.");
    expect(feedIds()).toEqual(["feed-a", "feed-b"]);
    expect(await adapter().read(dataJsonPath)).toBe(before);
  });

  it("applies the file's article state, including explicit resets", async () => {
    pick({
      feeds: [
        {
          ...persistedFeed("feed-a"),
          items: [article("feed-a", { starred: false, read: true })],
        },
      ],
    });
    (await dialogButton("Replace")).click();
    await expectSuccess();

    await loadPlugin();
    const item = plugin.settings.feeds[0]?.items[0];
    expect(Boolean(item?.starred)).toBe(false);
    expect(item?.read).toBe(true);
  });

  it.each([
    ["{", "Import failed: this file is not valid JSON."],
    [
      JSON.stringify({
        metadataStorageMode: "vault-location",
        metadataStorageFolder: "Elsewhere",
      }),
      "Import failed: this file has no feed list, so it is not a full data.json export.",
    ],
    [
      "[]",
      "Import failed: this file has no feed list, so it is not a full data.json export.",
    ],
  ])("rejects %s without asking", async (content, message) => {
    pick(content);
    await expectNotice(message);
    expect(document.body.textContent).not.toContain("Replace your feeds?");
    expect(feedIds()).toEqual(["feed-a", "feed-b"]);
  });

  it.each([
    ["an empty entry", [null]],
    ["a text entry", ["feed"]],
    ["a feed without a URL", [{}]],
    ["items that are not a list", [{ ...persistedFeed("x"), items: {} }]],
    ["an empty article", [{ ...persistedFeed("x"), items: [null] }]],
  ])("rejects a feed list with %s without asking", async (_label, feeds) => {
    pick({ feeds });
    await expectNotice("Import failed: this file's feed list is damaged.");
    expect(document.body.textContent).not.toContain("Replace your feeds?");
    expect(feedIds()).toEqual(["feed-a", "feed-b"]);
  });

  it("accepts an export of an empty dashboard", async () => {
    pick({ feeds: [] });
    const replace = await dialogButton("Replace");
    expect(document.body.textContent).toContain("Feeds: 2 → 0");
    expect(document.body.textContent).not.toContain("contains no articles");
    replace.click();
    await expectSuccess();
    expect((await readJson<{ feeds: unknown[] }>(dataJsonPath)).feeds).toEqual(
      [],
    );
  });

  it("warns that a file with feeds but no articles removes the current ones", async () => {
    pick({ storageMode: "vault-shards", feeds: [persistedFeed("feed-a")] });
    await dialogButton("Replace");
    expect(document.body.textContent).toContain(
      "This file contains no articles. Your current articles will be removed, and feeds will fill again when they refresh.",
    );
  });

  it("reports storage that became read-only while the file was read", async () => {
    pick({ feeds: [] });
    vi.spyOn(plugin, "isStorageWriteBlocked", "get").mockReturnValue(true);
    await expectNotice(NOT_SAVED);
    expect(document.body.textContent).not.toContain("Replace your feeds?");
    expect(feedIds()).toEqual(["feed-a", "feed-b"]);
  });

  it.each(["Import legacy data.json", "Import user preferences"])(
    "%s reports storage that became read-only while the dialog was open",
    async (button) => {
      const before = await adapter().read(dataJsonPath);
      pick({ feeds: [] }, button);
      const replace = await dialogButton("Replace");
      vi.spyOn(plugin, "isStorageWriteBlocked", "get").mockReturnValue(true);
      replace.click();
      await expectNotice(NOT_SAVED);
      expect(feedIds()).toEqual(["feed-a", "feed-b"]);
      expect(await adapter().read(dataJsonPath)).toBe(before);
    },
  );

  it.each(["Import legacy data.json", "Import user preferences"])(
    "%s restores the previous data when the save fails partway",
    async (button) => {
      failMetadataWrites("once");
      pick(
        {
          refreshInterval: 45,
          feeds: [
            { ...persistedFeed("feed-new"), items: [article("feed-new")] },
          ],
        },
        button,
      );
      (await dialogButton("Replace")).click();
      await expectNotice(NOT_SAVED);

      expect(feedIds()).toEqual(["feed-a", "feed-b"]);
      expect(plugin.settings.refreshInterval).toBe(
        DEFAULT_SETTINGS.refreshInterval,
      );
      await loadPlugin();
      expect(feedIds()).toEqual(["feed-a", "feed-b"]);
      for (const feed of plugin.settings.feeds) {
        expect(feed.items).toHaveLength(1);
        expect(feed.items[0]?.starred).toBe(true);
      }
      expect(await app.vault.adapter.exists(shardPath("feed-new"))).toBe(false);
    },
  );

  // A failed import can only restore the articles this device had loaded, so
  // it must never start while a feed's shard could not be read.
  it.each([
    ["corrupt", '{"feedId":"feed-b","items":['],
    ["missing", null],
  ])("is disabled while a feed's shard is %s", async (_label, shard) => {
    if (shard === null) await app.vault.adapter.remove(shardPath("feed-b"));
    else await adapter().write(shardPath("feed-b"), shard);
    await loadPlugin();
    expect(plugin.getUnloadedShardFeedCount()).toBe(1);

    const containerEl = document.body.createDiv();
    renderImportExportSettingsSections(containerEl, plugin);
    for (const label of [
      "Import legacy data.json",
      "Import user preferences",
    ]) {
      const button = findFileActionButton(containerEl, label);
      expect(button?.disabled).toBe(true);
    }
  });

  describe("when another device's article state syncs in while the dialog is open", () => {
    async function syncUserState(): Promise<void> {
      await adapter().write(
        userStatePath,
        JSON.stringify({
          version: 3,
          states: {
            "feed-a:feed-a-guid": { starred: true, read: false },
            "feed-b:feed-b-guid": { starred: false, read: true },
          },
        }),
      );
    }

    it("still applies the file's article state", async () => {
      pick({
        feeds: [
          {
            ...persistedFeed("feed-a"),
            items: [article("feed-a", { starred: false, read: true })],
          },
        ],
      });
      const replace = await dialogButton("Replace");
      await syncUserState();
      replace.click();
      await expectSuccess();

      await loadPlugin();
      const item = plugin.settings.feeds[0]?.items[0];
      expect(Boolean(item?.starred)).toBe(false);
      expect(item?.read).toBe(true);
    });

    it("keeps the synced state when the save fails", async () => {
      failMetadataWrites("once");
      pick({ feeds: [] });
      const replace = await dialogButton("Replace");
      await syncUserState();
      replace.click();
      await expectNotice(NOT_SAVED);

      await loadPlugin();
      const item = plugin.settings.feeds[1]?.items[0];
      expect(Boolean(item?.starred)).toBe(false);
      expect(item?.read).toBe(true);
    });
  });

  describe("when another device's data.json syncs in while the dialog is open", () => {
    /** The other device added feed-c and changed a preference. */
    async function syncDataJson(): Promise<void> {
      const synced = await readJson<{ feeds: unknown[] }>(dataJsonPath);
      await adapter().write(
        shardPath("feed-c"),
        JSON.stringify({
          version: 1,
          feedId: "feed-c",
          feedUrl: "https://example.com/feed-c.xml",
          updatedAt: 0,
          items: [article("feed-c")],
        }),
      );
      await adapter().write(
        dataJsonPath,
        JSON.stringify({
          ...synced,
          refreshInterval: 77,
          feeds: [...synced.feeds, persistedFeed("feed-c")],
        }),
      );
    }

    it.each([
      ["data.json", dataJsonPath],
      ["user-state.json", userStatePath],
    ])(
      "keeps the synced feed and preference when saving %s fails",
      async (_label, failingPath) => {
        pick({
          refreshInterval: 45,
          feeds: [
            {
              ...persistedFeed("feed-new"),
              items: [article("feed-new", { starred: true })],
            },
          ],
        });
        const replace = await dialogButton("Replace");
        await syncDataJson();
        failMetadataWrites("once", failingPath);
        replace.click();
        await expectNotice(NOT_SAVED);

        for (const reload of [false, true]) {
          if (reload) await loadPlugin();
          expect(feedIds()).toEqual(["feed-a", "feed-b", "feed-c"]);
          expect(plugin.settings.refreshInterval).toBe(77);
          expect(plugin.settings.feeds[2]?.items).toHaveLength(1);
        }
      },
    );

    it("imports only what the file holds", async () => {
      pick({
        refreshInterval: DEFAULT_SETTINGS.refreshInterval,
        feeds: [{ ...persistedFeed("feed-new"), items: [article("feed-new")] }],
      });
      const replace = await dialogButton("Replace");
      await syncDataJson();
      replace.click();
      await expectSuccess();

      for (const reload of [false, true]) {
        if (reload) await loadPlugin();
        expect(feedIds()).toEqual(["feed-new"]);
        expect(plugin.settings.refreshInterval).toBe(
          DEFAULT_SETTINGS.refreshInterval,
        );
      }
    });
  });

  describe("when other work overlaps the import", () => {
    async function shardItemCount(feedId: string): Promise<number> {
      const shard = await readJson<{ items: unknown[] }>(shardPath(feedId));
      return shard.items.length;
    }

    /** Expects both feeds to hold their article in memory and in storage. */
    async function expectPreviousArticles(): Promise<void> {
      for (const reload of [false, true]) {
        if (reload) await loadPlugin();
        expect(feedIds()).toEqual(["feed-a", "feed-b"]);
        expect(plugin.settings.feeds.map((feed) => feed.items.length)).toEqual([
          1, 1,
        ]);
      }
      expect(await shardItemCount("feed-a")).toBe(1);
      expect(await shardItemCount("feed-b")).toBe(1);
    }

    const delay = (ms: number): Promise<void> =>
      new Promise((resolve) => window.setTimeout(resolve, ms));

    /** Runs `action` just before the import's first write of data.json. */
    function onFirstMetadataWrite(action: () => void): void {
      const write = adapter().write.bind(adapter());
      let armed = true;
      vi.spyOn(adapter(), "write").mockImplementation(async (path, content) => {
        if (path === dataJsonPath && armed) {
          armed = false;
          action();
        }
        return write(path, content);
      });
    }

    /** Holds every feed fetch until the returned function runs. */
    function holdFetches(): () => void {
      let release = (): void => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      vi.spyOn(FeedParser.prototype, "refreshFeed").mockImplementation(
        async (feed) => {
          await held;
          return feed;
        },
      );
      return release;
    }

    /** The current feeds' addresses, without the articles held here. */
    const emptiedFeeds = {
      feeds: [
        { ...persistedFeed("feed-a"), items: [] },
        { ...persistedFeed("feed-b"), items: [] },
      ],
    };

    it("keeps articles that synced in on their own when the save fails", async () => {
      pick({ feeds: [] });
      const replace = await dialogButton("Replace");
      const shard = await readJson<{ items: unknown[] }>(shardPath("feed-a"));
      await adapter().write(
        shardPath("feed-a"),
        JSON.stringify({
          ...shard,
          items: [
            ...shard.items,
            article("feed-a", {
              guid: "synced",
              link: "https://example.com/feed-a/2",
            }),
          ],
        }),
      );
      failMetadataWrites("once");
      replace.click();
      await expectNotice(NOT_SAVED);

      expect(plugin.settings.feeds[0]?.items).toHaveLength(2);
      expect(await shardItemCount("feed-a")).toBe(2);
    });

    it("waits for a reload that starts as the import begins", async () => {
      pick({ feeds: [] });
      const replace = await dialogButton("Replace");
      const read = adapter().read.bind(adapter());
      const reloads: Promise<void>[] = [];
      vi.spyOn(adapter(), "read").mockImplementation(async (path) => {
        const content = await read(path);
        if (path === dataJsonPath && reloads.length === 0) {
          reloads.push(plugin.loadSettings());
          await delay(30);
        } else if (reloads.length > 0 && path === shardPath("feed-b")) {
          await delay(100);
        }
        return content;
      });
      failMetadataWrites("once");
      replace.click();
      await expectNotice(NOT_SAVED);
      expect(reloads).toHaveLength(1);
      await Promise.all(reloads);
      await plugin.saveSettings();

      await expectPreviousArticles();
    });

    it("keeps a refresh that starts mid-import away from the restored feeds", async () => {
      const release = holdFetches();
      let refresh: Promise<void> = Promise.resolve();
      onFirstMetadataWrite(() => {
        refresh = plugin.refreshFeeds();
        throw new Error("disk full");
      });
      pick(emptiedFeeds);
      (await dialogButton("Replace")).click();
      await expectNotice(NOT_SAVED);
      release();
      await refresh;

      await expectPreviousArticles();
    });

    it("holds another save until the previous data is restored", async () => {
      let otherSave: Promise<void> = Promise.resolve();
      const write = adapter().write.bind(adapter());
      let metadataWrites = 0;
      vi.spyOn(adapter(), "write").mockImplementation(async (path, content) => {
        if (path === dataJsonPath) {
          metadataWrites += 1;
          if (metadataWrites === 1) {
            otherSave = plugin.saveSettings();
            throw new Error("disk full");
          }
          // Lets a save that did not wait land after the restore.
          if (metadataWrites === 2) await delay(5);
        }
        return write(path, content);
      });
      pick({ feeds: [{ ...persistedFeed("feed-a"), items: [] }] });
      (await dialogButton("Replace")).click();
      await expectNotice(NOT_SAVED);
      await otherSave;

      await expectPreviousArticles();
    });

    it("stops a running refresh so it cannot undo the import", async () => {
      const release = holdFetches();
      const refresh = plugin.refreshFeeds();
      await vi.waitFor(() =>
        expect(FeedParser.prototype.refreshFeed).toHaveBeenCalled(),
      );
      pick({
        feeds: [
          {
            ...persistedFeed("feed-a"),
            feedId: "feed-imported",
            items: [article("feed-a", { title: "Imported" })],
          },
        ],
      });
      (await dialogButton("Replace")).click();
      await expectSuccess();
      release();
      await refresh;

      for (const reload of [false, true]) {
        if (reload) await loadPlugin();
        expect(feedIds()).toEqual(["feed-imported"]);
        expect(plugin.settings.feeds[0]?.items[0]?.title).toBe("Imported");
      }
    });

    describe.each([
      [
        "Import portable data bundle",
        "Portable data bundle imported",
        () => plugin.getPortableDataBundle(),
      ],
      [
        "Import feed bundle",
        "Feed bundle imported",
        () => plugin.getFeedBundle(),
      ],
    ])("%s (#2284)", (buttonText, imported, exportBundle) => {
      /** Exports the vault, then removes the star of each article. */
      async function exportThenRemoveStars(): Promise<unknown> {
        const bundle: unknown = JSON.parse(JSON.stringify(exportBundle()));
        for (const feed of plugin.settings.feeds) {
          for (const item of feed.items) item.starred = false;
        }
        await plugin.saveSettings();
        expect(stars()).toEqual([false, false]);
        return bundle;
      }

      function stars(): boolean[] {
        return plugin.settings.feeds.flatMap((feed) =>
          feed.items.map((item) => Boolean(item.starred)),
        );
      }

      async function expectRestoredStars(): Promise<void> {
        expect(stars()).toEqual([true, true]);
        await loadPlugin();
        expect(stars()).toEqual([true, true]);
      }

      it("keeps the restored articles when a refresh was running", async () => {
        const bundle = await exportThenRemoveStars();
        const release = holdFetches();
        const refresh = plugin.refreshFeeds();
        await vi.waitFor(() =>
          expect(FeedParser.prototype.refreshFeed).toHaveBeenCalled(),
        );
        pick(bundle, buttonText);
        (await dialogButton("Replace")).click();
        await vi.waitFor(() => expect(notices()).toContain(imported));
        release();
        await refresh;

        await expectRestoredStars();
      });

      it("changes nothing when synced changes cannot be loaded", async () => {
        const { feedStorageRepository } = plugin as unknown as {
          feedStorageRepository: { refreshArticleState(): Promise<void> };
        };
        pick(await exportThenRemoveStars(), buttonText);
        const replace = await dialogButton("Replace");
        await adapter().write(
          userStatePath,
          JSON.stringify({ version: 3, states: {} }),
        );
        const before = await adapter().read(dataJsonPath);
        vi.spyOn(
          feedStorageRepository,
          "refreshArticleState",
        ).mockRejectedValue(new Error("EIO boom"));
        replace.click();
        await expectNotice(NOT_SAVED);

        expect(stars()).toEqual([false, false]);
        expect(await adapter().read(dataJsonPath)).toBe(before);
      });
    });

    /** Holds the fetch behind updating, adding or importing one feed. */
    function holdParse(): () => void {
      let release = (): void => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      vi.spyOn(FeedParser.prototype, "parseFeed").mockImplementation(
        async (url) => {
          await held;
          const feedId = url.replace(/^.*\/|\.xml$/g, "");
          return {
            ...persistedFeed(feedId),
            items: [article(feedId, { title: "Fetched" })] as FeedItem[],
          };
        },
      );
      return release;
    }

    async function whenParsing(): Promise<void> {
      await vi.waitFor(() =>
        expect(FeedParser.prototype.parseFeed).toHaveBeenCalled(),
      );
    }

    async function replaceFeedA(): Promise<void> {
      pick({
        feeds: [
          {
            ...persistedFeed("feed-a"),
            feedId: "feed-imported",
            items: [article("feed-a", { title: "Imported" })],
          },
        ],
      });
      (await dialogButton("Replace")).click();
      await expectSuccess();
    }

    async function expectImportedFeedA(): Promise<void> {
      for (const reload of [false, true]) {
        if (reload) await loadPlugin();
        expect(feedIds()).toEqual(["feed-imported"]);
        expect(plugin.settings.feeds[0]?.items[0]?.title).toBe("Imported");
      }
    }

    it("drops a feed update that was still fetching", async () => {
      const release = holdParse();
      const view = new RssDashboardView(
        { app } as unknown as WorkspaceLeaf,
        plugin,
      );
      vi.spyOn(view, "render").mockImplementation(() => {});
      const update = (
        view as unknown as { handleUpdateFeed(feed: Feed): Promise<void> }
      ).handleUpdateFeed(plugin.settings.feeds[0]);
      await whenParsing();
      await replaceFeedA();
      release();
      await update;

      expect(notices()).toEqual([
        'Updating feed "feed-a"...',
        'Couldn\'t update "feed-a" because an import started.',
      ]);
      await expectImportedFeedA();
    });

    it("drops a retried feed import that was still fetching", async () => {
      const release = holdParse();
      plugin.addStatusBarItem = () => document.body.createDiv();
      plugin.retryFeedImport(plugin.settings.feeds[0]);
      await whenParsing();
      await replaceFeedA();
      release();
      await delay(20);

      await expectImportedFeedA();
    });

    it("says that a feed still being added was not added", async () => {
      const release = holdParse();
      const added = plugin.addFeed(
        "feed-c",
        "https://example.com/feed-c.xml",
        "RSS",
      );
      await whenParsing();
      failMetadataWrites("once");
      pick(emptiedFeeds);
      (await dialogButton("Replace")).click();
      await expectNotice(NOT_SAVED);
      release();

      expect(await added).toBe(false);
      expect(notices()).toContain(
        'Couldn\'t add "feed-c" because an import started.',
      );
      await expectPreviousArticles();
    });

    it("refreshes again once the import is done", async () => {
      pick(emptiedFeeds);
      (await dialogButton("Replace")).click();
      await expectSuccess();
      holdFetches()();
      await plugin.refreshFeeds();
      expect(FeedParser.prototype.refreshFeed).toHaveBeenCalledTimes(2);
    });
  });

  it("changes nothing when synced changes cannot be loaded", async () => {
    const { feedStorageRepository } = plugin as unknown as {
      feedStorageRepository: { refreshArticleState(): Promise<void> };
    };
    const before = await adapter().read(dataJsonPath);
    pick({ feeds: [] });
    const replace = await dialogButton("Replace");
    await adapter().write(
      userStatePath,
      JSON.stringify({ version: 3, states: {} }),
    );
    vi.spyOn(feedStorageRepository, "refreshArticleState").mockRejectedValue(
      new Error("EIO boom"),
    );
    replace.click();
    await expectNotice(NOT_SAVED);
    expect(feedIds()).toEqual(["feed-a", "feed-b"]);
    expect(await adapter().read(dataJsonPath)).toBe(before);
  });

  it("changes nothing when user-state.json became unreadable", async () => {
    const before = await adapter().read(dataJsonPath);
    pick({ feeds: [] });
    const replace = await dialogButton("Replace");
    await adapter().write(userStatePath, '{"version":3,"states":{');
    replace.click();
    await expectNotice(NOT_SAVED);
    expect(feedIds()).toEqual(["feed-a", "feed-b"]);
    expect(await adapter().read(dataJsonPath)).toBe(before);
    expect(await app.vault.adapter.exists(shardPath("feed-a"))).toBe(true);
  });

  it("reports storage that became read-only partway through the save", async () => {
    const { settingsStore } = plugin as unknown as {
      settingsStore: { isStagedArrivalReadOnly: boolean };
    };
    pick({
      feeds: [{ ...persistedFeed("feed-new"), items: [article("feed-new")] }],
    });
    const replace = await dialogButton("Replace");
    const write = adapter().write.bind(adapter());
    vi.spyOn(adapter(), "write").mockImplementation(async (path, content) => {
      await write(path, content);
      if (path === shardPath("feed-new")) {
        vi.spyOn(
          settingsStore,
          "isStagedArrivalReadOnly",
          "get",
        ).mockReturnValue(true);
      }
    });
    replace.click();
    await expectNotice(NOT_RESTORED);
  });

  it("restores memory only when storage blocks just before the first write", async () => {
    const { settingsStore } = plugin as unknown as {
      settingsStore: {
        isStagedArrivalReadOnly: boolean;
        settleJournalAppends(): Promise<void>;
      };
    };
    pick({ feeds: [] });
    const replace = await dialogButton("Replace");
    vi.spyOn(settingsStore, "settleJournalAppends").mockImplementation(
      async () => {
        vi.spyOn(
          settingsStore,
          "isStagedArrivalReadOnly",
          "get",
        ).mockReturnValue(true);
      },
    );
    replace.click();
    await expectNotice(NOT_SAVED);
    expect(feedIds()).toEqual(["feed-a", "feed-b"]);
  });

  it("reports success when only the redraw fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(plugin, "refreshDashboardViews").mockRejectedValue(
      new Error("redraw boom"),
    );
    pick({ feeds: [] });
    (await dialogButton("Replace")).click();
    await expectSuccess();
    expect(notices()).toEqual([]);
  });

  it("reports the failed save even when the redraw fails too", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(plugin, "refreshDashboardViews").mockRejectedValue(
      new Error("redraw boom"),
    );
    failMetadataWrites("once");
    pick({ feeds: [] });
    (await dialogButton("Replace")).click();
    await expectNotice(NOT_SAVED);
  });

  it("says so when the previous data cannot be restored either", async () => {
    failMetadataWrites("always");
    pick({ feeds: [] });
    (await dialogButton("Replace")).click();
    await expectNotice(NOT_RESTORED);
    expect(notices()).not.toContain(NOT_SAVED);
    expect(feedIds()).toEqual(["feed-a", "feed-b"]);
  });
});
