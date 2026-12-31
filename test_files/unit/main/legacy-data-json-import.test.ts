/**
 * The "Import legacy data.json" button in a Shard storage v2 vault (#2127),
 * driven through the real button, confirmation dialog and storage.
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
import { App, type PluginManifest } from "obsidian";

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
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
} from "../../../src/types/types";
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

describe("importing a legacy data.json (issue #2127)", () => {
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

  /** Picks `content` as the file of the section's import button. */
  function pick(content: unknown, buttonText = "Import legacy data.json") {
    const containerEl = document.body.createDiv();
    renderImportExportSettingsSections(containerEl, plugin);
    Array.from(containerEl.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent === buttonText)
      ?.click();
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

  /** Makes writes of data.json fail: the first one, or all of them. */
  function failMetadataWrites(times: "once" | "always"): void {
    const write = adapter().write.bind(adapter());
    let failed = false;
    vi.spyOn(adapter(), "write").mockImplementation(async (path, content) => {
      if (path.startsWith(dataJsonPath) && (times === "always" || !failed)) {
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

  function markLoadFailed(): void {
    (plugin as unknown as { settingsLoadFailed: boolean }).settingsLoadFailed =
      true;
  }

  it.each(["Import legacy data.json", "Import user preferences"])(
    "%s reports settings that failed to load while the dialog was open",
    async (button) => {
      const before = await adapter().read(dataJsonPath);
      pick({ feeds: [] }, button);
      const replace = await dialogButton("Replace");
      markLoadFailed();
      replace.click();
      await expectNotice(NOT_SAVED);
      expect(feedIds()).toEqual(["feed-a", "feed-b"]);
      expect(await adapter().read(dataJsonPath)).toBe(before);
    },
  );

  it("writes nothing when user-state.json cannot be read", async () => {
    const before = await adapter().read(dataJsonPath);
    pick({ feeds: [] });
    const replace = await dialogButton("Replace");
    await adapter().write(userStatePath, "{");
    replace.click();
    await expectNotice(NOT_SAVED);
    expect(feedIds()).toEqual(["feed-a", "feed-b"]);
    expect(await adapter().read(dataJsonPath)).toBe(before);
    expect(await app.vault.adapter.exists(shardPath("feed-a"))).toBe(true);
  });

  it("keeps a synced change that arrived before the import when the save fails", async () => {
    pick({ refreshInterval: 45, feeds: [] });
    const replace = await dialogButton("Replace");
    const synced = await readJson<Record<string, unknown>>(dataJsonPath);
    await adapter().write(
      dataJsonPath,
      JSON.stringify({ ...synced, refreshInterval: 90 }),
    );
    // Fails after data.json is written, so only the loaded value can return.
    const write = adapter().write.bind(adapter());
    let failed = false;
    vi.spyOn(adapter(), "write").mockImplementation(async (path, content) => {
      if (path.startsWith(userStatePath) && !failed) {
        failed = true;
        throw new Error("disk full");
      }
      await write(path, content);
    });
    replace.click();
    await expectNotice(NOT_SAVED);
    expect(plugin.settings.refreshInterval).toBe(90);
    expect(await readJson(dataJsonPath)).toMatchObject({
      refreshInterval: 90,
    });
  });

  it("stops feed updates while a legacy data.json is applied", async () => {
    const tracker = (
      plugin as unknown as {
        feedOperationTracker: { pause(): unknown };
      }
    ).feedOperationTracker;
    const pause = vi.spyOn(tracker, "pause");
    pick({ feeds: [] });
    (await dialogButton("Replace")).click();
    await expectSuccess();
    expect(pause).toHaveBeenCalled();
  });

  it("does not claim nothing changed when a shard was unreadable", async () => {
    await adapter().write(shardPath("feed-b"), '{"feedId":"feed-b","items":[');
    await loadPlugin();
    expect(plugin.getUnloadedShardFeedCount()).toBe(1);
    failMetadataWrites("once");
    pick({ feeds: [] });
    (await dialogButton("Replace")).click();
    await expectNotice(NOT_RESTORED);
  });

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

  it("says so when the previous data cannot be restored either", async () => {
    failMetadataWrites("always");
    pick({ feeds: [] });
    (await dialogButton("Replace")).click();
    await expectNotice(NOT_RESTORED);
    expect(notices()).not.toContain(NOT_SAVED);
    expect(feedIds()).toEqual(["feed-a", "feed-b"]);
  });
});
