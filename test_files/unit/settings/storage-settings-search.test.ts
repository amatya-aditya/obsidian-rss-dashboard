import { beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { Setting } from "obsidian";
import type { SettingDefinitionRender } from "obsidian";
import {
  createStorageSettingsPage,
  type StorageSettingsPagePlugin,
} from "../../../src/settings/storage-search-definitions";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import type { RssDashboardSettings } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

/** Group, name and the stored value each searchable row edits. */
const INVENTORY: [string, string, string][] = [
  ["Storage", "Feed storage mode", "storageMode"],
  ["Storage", "Feed storage folder", "storageFolder"],
  ["Metadata storage", "Metadata data.json location", "metadataStorageFolder"],
  ["Default folders", "Default Mastodon folder", "defaultMastodonFolder"],
  ["Default folders", "Default YouTube folder", "defaultYouTubeFolder"],
  ["Default folders", "Default podcast folder", "defaultPodcastFolder"],
  ["Default folders", "Default RSS folder", "defaultRssFolder"],
  ["Default folders", "Default smallweb folder", "defaultSmallwebFolder"],
];

/** Stored storage values with no control of their own. */
const EXCLUDED = [
  // Set by applying the metadata location.
  "metadataStorageMode",
  // Format versions, written by migrations.
  "storageSchemaVersion",
  "metadataStorageSchemaVersion",
];

function createPlugin(overrides: Record<string, unknown> = {}) {
  const settings = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  return {
    app: obsidian.App.createMock(),
    manifest: { id: "rss-dashboard", dir: ".obsidian/plugins/rss-dashboard" },
    settings,
    isStorageWriteBlocked: false,
    isReadOnlyStorage: false,
    saveSettings: vi.fn(async () => {}),
    getActiveDashboardView: vi.fn(async () => null),
    getOrphanedUserStatePath: vi.fn(async () => null),
    getMetadataFilePath: vi.fn(() => "data.json"),
    getStorageStatus: vi.fn(() => ({
      mode: "vault-shards-v2" as const,
      folder: "x",
      shardCount: 0,
      feedCount: 0,
      migrationReady: false,
      lastRepairResult: "Not yet run",
    })),
    checkStorageHealth: vi.fn(async () => ({
      kind: "unavailable" as const,
      reason: "Not exercised here.",
    })),
    getUnloadedShardFeedCount: vi.fn(() => 0),
    repairVaultStorage: vi.fn(async () => ({ skippedFeedCount: 0 })),
    previewRepairVaultStorage: vi.fn(),
    migrateMetadataToVaultLocation: vi.fn(async () => {}),
    openStorageMigrationModal: vi.fn(),
    exportPortableDataBundle: vi.fn(async () => {}),
    retryStagedStorageRecovery: vi.fn(async () => {}),
    ...overrides,
  };
}
type TestPlugin = ReturnType<typeof createPlugin>;

interface Row {
  name: string;
  desc?: string;
  searchable?: unknown;
  render?: SettingDefinitionRender["render"];
}

function rows(plugin: TestPlugin): [string | undefined, Row][] {
  const page = createStorageSettingsPage(
    plugin as unknown as StorageSettingsPagePlugin,
  );
  return (page.items as { heading?: string; items: Row[] }[]).flatMap((group) =>
    group.items.map((item): [string | undefined, Row] => [group.heading, item]),
  );
}

function draw(plugin: TestPlugin, name: string): HTMLElement {
  const row = rows(plugin).find(([, item]) => item.name === name)?.[1];
  const setting = new Setting(document.body.appendChild(createDiv()));
  row?.render?.(
    setting,
    {} as Parameters<SettingDefinitionRender["render"]>[1],
  );
  return setting.settingEl;
}

function button(row: HTMLElement, text: string): HTMLButtonElement {
  return Array.from(row.querySelectorAll("button")).find(
    (candidate) => candidate.textContent === text,
  )!;
}

function type(row: HTMLElement, value: string): void {
  const input = row.querySelector<HTMLInputElement>('input[type="text"]')!;
  input.value = value;
  input.dispatchEvent(new Event("input"));
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
}

describe("Storage page definitions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    document.body.empty();
  });

  it("is a page named Storage, and the old view has no such tab", () => {
    const page = createStorageSettingsPage(
      createPlugin() as unknown as StorageSettingsPagePlugin,
    );

    expect(page.name).toBe("Storage");
  });

  it("lists each preference once, in its group", () => {
    const listed = rows(createPlugin()).filter(
      ([, row]) => row.searchable !== false,
    );

    expect(listed.map(([group, row]) => [group, row.name])).toEqual([
      ...INVENTORY.map(([group, name]) => [group, name]),
      // A button, but people look for it by name.
      ["Deleted articles", "Recently deleted articles"],
    ]);
  });

  it("accounts for every stored storage value, so a new one needs a row", () => {
    const stored = [
      ...Object.keys(DEFAULT_SETTINGS).filter((key) => /storage/i.test(key)),
      ...Object.keys(DEFAULT_SETTINGS.media).filter((key) =>
        /^default.*Folder$/.test(key),
      ),
    ];

    expect([...INVENTORY.map(([, , key]) => key), ...EXCLUDED].sort()).toEqual(
      stored.sort(),
    );
  });

  it("keeps status and buttons out of Settings search", () => {
    const hidden = rows(createPlugin())
      .filter(([, row]) => row.searchable === false)
      .map(([, row]) => row.name);

    expect(hidden).toEqual([
      "Reset folder names",
      "Storage status",
      "Storage health check",
      "Leftover article state file",
      "Repair storage",
      "Import and export",
    ]);
  });

  it("shows the storage status as one labelled line per fact", () => {
    const row = draw(createPlugin(), "Storage status");
    const texts = (tag: string) =>
      Array.from(row.querySelectorAll(tag), (el) => el.textContent);

    expect(texts("dt")).toEqual([
      "Storage mode",
      "Feed folder",
      "Metadata file",
      "Feeds",
      "Last repair",
    ]);
    expect(texts("dd")[0]).toBe("Shard storage v2");
  });

  it("leaves import and export to the Import/Export page", () => {
    const plugin = createPlugin();
    const labels = rows(plugin).flatMap(([, row]) =>
      Array.from(
        draw(plugin, row.name).querySelectorAll("button"),
        (el) => el.textContent,
      ),
    );

    expect(labels).toContain("Repair/rebuild storage");
    expect(
      labels.filter((label) => /import|export/i.test(label ?? "")),
    ).toEqual([]);
  });

  it("adds the read-only banner, outside search, only when read-only", () => {
    const plugin = createPlugin({
      isStorageWriteBlocked: true,
      isReadOnlyStorage: true,
    });
    plugin.settings.storageMode = "legacy-json";

    const [, first] = rows(plugin)[0];

    expect(first.searchable).toBe(false);
    expect(draw(plugin, first.name).textContent).toContain("is read-only");
  });

  it("puts each Apply button on the row of the folder it applies", () => {
    const plugin = createPlugin();

    expect(button(draw(plugin, "Feed storage folder"), "Apply")).toBeDefined();
    expect(
      button(
        draw(plugin, "Metadata data.json location"),
        "Apply metadata location",
      ),
    ).toBeDefined();
  });

  it("disables fields and writing buttons with a reason while files arrive", () => {
    const plugin = createPlugin({ isStorageWriteBlocked: true });

    for (const [, name] of INVENTORY.slice(1)) {
      const row = draw(plugin, name);
      expect(row.querySelector("input")?.disabled).toBe(true);
      expect(row.textContent).toContain("synced files are arriving");
    }
    expect(button(draw(plugin, "Feed storage folder"), "Apply").disabled).toBe(
      true,
    );
    expect(
      button(draw(plugin, "Reset folder names"), "Default folder names")
        .disabled,
    ).toBe(true);
    const repair = draw(plugin, "Repair storage");
    expect(button(repair, "Repair/rebuild storage").disabled).toBe(true);
    expect(repair.textContent).toContain("synced files are arriving");
  });

  it("accepts no change from a page drawn before storage became blocked", async () => {
    const plugin = createPlugin();
    const folder = draw(plugin, "Feed storage folder");
    const metadata = draw(plugin, "Metadata data.json location");
    const rss = draw(plugin, "Default RSS folder");
    const actions = draw(plugin, "Repair storage");
    type(folder, "Moved");
    type(metadata, "Meta");

    plugin.isStorageWriteBlocked = true;
    button(folder, "Apply").click();
    button(metadata, "Apply metadata location").click();
    button(actions, "Repair/rebuild storage").click();
    type(rss, "Elsewhere");
    await settle();

    expect(plugin.settings.storageFolder).toBe(DEFAULT_SETTINGS.storageFolder);
    expect(plugin.settings.media.defaultRssFolder).toBe("RSS");
    expect(plugin.repairVaultStorage).not.toHaveBeenCalled();
    expect(plugin.previewRepairVaultStorage).not.toHaveBeenCalled();
    expect(plugin.migrateMetadataToVaultLocation).not.toHaveBeenCalled();
    expect(plugin.saveSettings).not.toHaveBeenCalled();
  });
});
