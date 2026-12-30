import process from "node:process";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import {
  DEFAULT_SETTINGS,
  type Folder,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { renderStoragePage } from "./support/render-storage-page";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import type RssDashboardPlugin from "../../../main";

function cloneSettings(): RssDashboardSettings {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as RssDashboardSettings;
}

function flushPromises(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function getSettingByName(containerEl: HTMLElement, name: string): HTMLElement {
  const settingEls = Array.from(containerEl.querySelectorAll(".setting-item"));
  const match = settingEls.find((el) => {
    const nameEl = el.querySelector(".setting-item-name");
    return nameEl?.textContent === name;
  });

  if (!match) {
    throw new Error(`Setting not found: ${name}`);
  }

  return match as HTMLElement;
}

function sampleFolders(): Folder[] {
  return [
    { name: "YouTube", subfolders: [] },
    { name: "Podcast", subfolders: [] },
  ];
}

function createPlugin() {
  return {
    app: obsidian.App.createMock(),
    manifest: { id: "rss-dashboard", dir: ".obsidian/plugins/rss-dashboard" },
    settingTab: { display: vi.fn() },
    settings: cloneSettings(),
    saveSettings: vi.fn(async () => {}),
    getActiveDashboardView: vi.fn(async () => null),
    getOrphanedUserStatePath: vi.fn(async () => null),
    getMetadataFilePath: vi.fn(() => "rss-dashboard-data/data.json"),
    checkStorageHealth: vi.fn(async () => ({
      kind: "unavailable" as const,
      reason: "Not exercised here.",
    })),
    getStorageStatus: vi.fn(() => ({
      mode: "legacy-json" as const,
      folder: ".rss-dashboard-data/feeds",
      shardCount: 0,
      feedCount: 0,
      migrationReady: true,
      lastRepairResult: "Not yet run",
    })),
    migrateToVaultStorage: vi.fn(async () => {}),
    previewRepairVaultStorage: vi.fn(async () => ({
      rewriteCount: 1,
      skippedFeedTitles: [],
      shrinkingFeeds: [],
    })),
    repairVaultStorage: vi.fn(async () => ({ skippedFeedCount: 0 })),
    getUnloadedShardFeedCount: vi.fn(() => 0),
    importPortableDataBundleFromFile: vi.fn(async () => {}),
    exportPortableDataBundle: vi.fn(async () => {}),
    exportDataJson: vi.fn(async () => {}),
    openStorageFolderInSystem: vi.fn(async () => {}),
    migrateMetadataToVaultLocation: vi.fn(async () => {}),
    revertMetadataToPluginDefault: vi.fn(async () => {}),
    clearPlaybackProgress: vi.fn(async () => 0),
    getActiveReaderView: vi.fn(async () => null),
  } as unknown as RssDashboardPlugin;
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("renderStoragePage() - default folders and metadata", () => {
  it("renders the storage section headings in the dedicated Storage tab", () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = createPlugin();

    renderStoragePage(containerEl, plugin);

    const names = Array.from(
      containerEl.querySelectorAll(".setting-item-name"),
    ).map((el) => el.textContent?.trim());

    expect(names).toContain("Storage");
    expect(names).toContain("Metadata storage");
    expect(names).toContain("Default folders");
  });

  it("states that an empty default folder means the vault root for every folder field", () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = createPlugin();

    renderStoragePage(containerEl, plugin);

    const folderNames = [
      "Default Mastodon folder",
      "Default YouTube folder",
      "Default podcast folder",
      "Default RSS folder",
      "Default smallweb folder",
    ];

    for (const name of folderNames) {
      const setting = getSettingByName(containerEl, name);
      expect(setting.textContent).toContain("Existing feeds keep their folder");
      expect(setting.textContent).toContain("vault root");
    }
  });

  it("renders and persists the supported default folder settings", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const settings = cloneSettings();
    settings.folders = sampleFolders();
    settings.media.defaultYouTubeFolder = "YouTube";
    settings.media.defaultSmallwebFolder = "Smallweb";

    const plugin = {
      ...createPlugin(),
      settings,
    } as unknown as RssDashboardPlugin;

    vi.spyOn(obsidian, "normalizePath").mockImplementation(
      (value: string) => `norm:${value}`,
    );

    renderStoragePage(containerEl, plugin);

    const youtubeInput = getSettingByName(
      containerEl,
      "Default YouTube folder",
    ).querySelector('input[type="text"]') as HTMLInputElement;
    youtubeInput.value = "Media/YouTube";
    youtubeInput.dispatchEvent(new Event("input"));

    const smallwebInput = getSettingByName(
      containerEl,
      "Default smallweb folder",
    ).querySelector('input[type="text"]') as HTMLInputElement;
    smallwebInput.value = "Web/Smallweb";
    smallwebInput.dispatchEvent(new Event("input"));

    await flushPromises();

    expect(plugin.settings.media.defaultYouTubeFolder).toBe(
      "norm:Media/YouTube",
    );
    expect(plugin.settings.media.defaultSmallwebFolder).toBe(
      "norm:Web/Smallweb",
    );
    expect(vi.mocked(plugin.saveSettings)).toHaveBeenCalledTimes(2);
  });

  // Real `normalizePath("")` returns "/" (#372), which would put new video
  // and podcast feeds in a feed folder named "/" instead of the root.
  it("stores an empty default folder, not '/', when the field is cleared", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const settings = cloneSettings();
    settings.media.defaultYouTubeFolder = "YouTube";
    settings.media.defaultPodcastFolder = "Podcast";

    const plugin = {
      ...createPlugin(),
      settings,
    } as unknown as RssDashboardPlugin;

    renderStoragePage(containerEl, plugin);

    const youtubeInput = getSettingByName(
      containerEl,
      "Default YouTube folder",
    ).querySelector('input[type="text"]') as HTMLInputElement;
    youtubeInput.value = "";
    youtubeInput.dispatchEvent(new Event("input"));

    const podcastInput = getSettingByName(
      containerEl,
      "Default podcast folder",
    ).querySelector('input[type="text"]') as HTMLInputElement;
    podcastInput.value = " / ";
    podcastInput.dispatchEvent(new Event("input"));

    await flushPromises();

    expect(plugin.settings.media.defaultYouTubeFolder).toBe("");
    expect(plugin.settings.media.defaultPodcastFolder).toBe("");
  });

  it("restores the default folder names from the reset action", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const settings = cloneSettings();
    settings.media.defaultMastodonFolder = "Custom/Mastodon";
    settings.media.defaultYouTubeFolder = "Custom/YouTube";
    settings.media.defaultPodcastFolder = "Custom/Podcast";
    settings.media.defaultRssFolder = "Custom/RSS";
    settings.media.defaultSmallwebFolder = "Custom/Smallweb";

    const plugin = {
      ...createPlugin(),
      settings,
    } as unknown as RssDashboardPlugin;

    renderStoragePage(containerEl, plugin);

    const resetSetting = getSettingByName(containerEl, "Reset folder names");
    const resetButton = resetSetting.querySelector(
      "button",
    ) as HTMLButtonElement;
    resetButton.click();
    await flushPromises();

    const defaults = DEFAULT_SETTINGS.media;
    expect(plugin.settings.media.defaultMastodonFolder).toBe(
      defaults.defaultMastodonFolder,
    );
    expect(plugin.settings.media.defaultYouTubeFolder).toBe(
      defaults.defaultYouTubeFolder,
    );
    expect(plugin.settings.media.defaultPodcastFolder).toBe(
      defaults.defaultPodcastFolder,
    );
    expect(plugin.settings.media.defaultRssFolder).toBe(
      defaults.defaultRssFolder,
    );
    expect(plugin.settings.media.defaultSmallwebFolder).toBe(
      defaults.defaultSmallwebFolder,
    );
    expect(vi.mocked(plugin.saveSettings)).toHaveBeenCalledTimes(1);
  });
});

async function applyMetadataLocation(
  containerEl: HTMLElement,
  folder: string,
): Promise<void> {
  const input = getSettingByName(
    containerEl,
    "Metadata data.json location",
  ).querySelector('input[type="text"]') as HTMLInputElement;
  input.value = folder;
  input.dispatchEvent(new Event("input"));
  const applyButton = Array.from(
    getSettingByName(
      containerEl,
      "Metadata data.json location",
    ).querySelectorAll("button"),
  ).find((button) => button.textContent === "Apply metadata location")!;
  applyButton.click();
  await flushPromises();
}

function findDialogByHeading(heading: string): HTMLElement | null {
  const match = Array.from(document.querySelectorAll(".modal h2")).find(
    (el) => el.textContent === heading,
  );
  return (match?.closest(".modal") as HTMLElement | null) ?? null;
}

function clickDialogButton(dialog: HTMLElement, text: string): void {
  const button = Array.from(dialog.querySelectorAll("button")).find(
    (el) => el.textContent === text,
  );
  if (!button) {
    throw new Error(`Button not found: ${text}`);
  }
  button.click();
}

const CLEAR_LOCATION_HEADING = "Move metadata data.json to the trash?";
const REPLACE_LIST_HEADING = "Replace the feed list in this folder?";

describe("renderStoragePage() - previous metadata copy cleanup", () => {
  function findCleanupModal(): HTMLElement | null {
    const heading = Array.from(document.querySelectorAll(".modal h2")).find(
      (el) => el.textContent === "Delete previous metadata copy?",
    );
    return (heading?.closest(".modal") as HTMLElement | null) ?? null;
  }

  function clickModalButton(modal: HTMLElement, text: string): void {
    const button = Array.from(modal.querySelectorAll("button")).find(
      (el) => el.textContent === text,
    );
    if (!button) {
      throw new Error(`Button not found: ${text}`);
    }
    button.click();
  }

  function createVaultLocationPlugin(folder: string) {
    const plugin = createPlugin();
    plugin.settings.metadataStorageMode = "vault-location";
    plugin.settings.metadataStorageFolder = folder;
    return plugin;
  }

  it("offers to delete the previous copy in a hidden vault folder and removes it", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = createVaultLocationPlugin(".rss-meta");
    const { vault } = plugin.app;
    await vault.createFolder(".rss-meta");
    await vault.create(".rss-meta/data.json", "{}");
    await vault.create(".rss-meta/user-state.json", "{}");

    renderStoragePage(containerEl, plugin);
    await applyMetadataLocation(containerEl, "rss-meta2");

    const modal = findCleanupModal();
    expect(modal).not.toBeNull();
    clickModalButton(modal as HTMLElement, "Delete previous copy");
    await flushPromises();

    expect(await vault.adapter.exists(".rss-meta/data.json")).toBe(false);
    expect(await vault.adapter.exists(".rss-meta/user-state.json")).toBe(false);
  });

  it("keeps the previous copy when storage becomes blocked while the offer is open", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = createVaultLocationPlugin("rss-meta");
    const { vault } = plugin.app;
    await vault.createFolder("rss-meta");
    await vault.create("rss-meta/data.json", "{}");

    renderStoragePage(containerEl, plugin);
    await applyMetadataLocation(containerEl, "rss-meta2");

    Object.assign(plugin, { isStorageWriteBlocked: true });
    clickModalButton(findCleanupModal()!, "Delete previous copy");
    await flushPromises();

    expect(await vault.adapter.exists("rss-meta/data.json")).toBe(true);
  });

  it("offers to delete the previous copy in a visible vault folder", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = createVaultLocationPlugin("rss-meta");
    const { vault } = plugin.app;
    await vault.createFolder("rss-meta");
    await vault.create("rss-meta/data.json", "{}");
    await vault.create("rss-meta/user-state.json", "{}");

    renderStoragePage(containerEl, plugin);
    await applyMetadataLocation(containerEl, "rss-meta2");

    const modal = findCleanupModal();
    expect(modal).not.toBeNull();
    clickModalButton(modal as HTMLElement, "Delete previous copy");
    await flushPromises();

    expect(await vault.adapter.exists("rss-meta/data.json")).toBe(false);
    expect(await vault.adapter.exists("rss-meta/user-state.json")).toBe(false);
  });

  it("keeps orphaned user state when cleaning up outside Shard storage v2", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = createVaultLocationPlugin("rss-meta");
    plugin.settings.storageMode = "legacy-json";
    const { vault } = plugin.app;
    await vault.createFolder("rss-meta");
    await vault.create("rss-meta/data.json", "{}");
    await vault.create("rss-meta/user-state.json", "{}");

    renderStoragePage(containerEl, plugin);
    await applyMetadataLocation(containerEl, "rss-meta2");

    const modal = findCleanupModal();
    expect(modal).not.toBeNull();
    clickModalButton(modal as HTMLElement, "Delete previous copy");
    await flushPromises();

    expect(await vault.adapter.exists("rss-meta/data.json")).toBe(false);
    expect(await vault.adapter.exists("rss-meta/user-state.json")).toBe(true);
  });

  it("offers to delete the old user-state file after reverting metadata storage", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = createVaultLocationPlugin("rss-meta");
    const { vault } = plugin.app;
    await vault.createFolder("rss-meta");
    await vault.create("rss-meta/data.json", "{}");
    await vault.create("rss-meta/user-state.json", "{}");
    vi.mocked(plugin.revertMetadataToPluginDefault).mockImplementation(
      async () => {
        const oldDataFile = vault.getAbstractFileByPath("rss-meta/data.json");
        if (oldDataFile) {
          await plugin.app.fileManager.trashFile(oldDataFile);
        }
      },
    );

    renderStoragePage(containerEl, plugin);
    await applyMetadataLocation(containerEl, "");
    clickDialogButton(
      findDialogByHeading(CLEAR_LOCATION_HEADING) as HTMLElement,
      "Move to trash",
    );
    await flushPromises();

    const modal = findCleanupModal();
    expect(modal).not.toBeNull();
    clickModalButton(modal as HTMLElement, "Delete previous copy");
    await flushPromises();

    expect(await vault.adapter.exists("rss-meta/data.json")).toBe(false);
    expect(await vault.adapter.exists("rss-meta/user-state.json")).toBe(false);
  });

  it("never offers to delete the plugin-default data.json, which becomes the bootstrap pointer", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = createPlugin();
    const { vault } = plugin.app;
    const pluginDir = `${vault.configDir}/plugins/rss-dashboard`;
    const bootstrapPath = `${pluginDir}/data.json`;
    await vault.adapter.mkdir(pluginDir);
    await vault.adapter.write(bootstrapPath, "{}");

    renderStoragePage(containerEl, plugin);
    await applyMetadataLocation(containerEl, "rss-meta");

    expect(findCleanupModal()).toBeNull();
    expect(await vault.adapter.exists(bootstrapPath)).toBe(true);
  });
});

function findCleanupModal(): HTMLElement | null {
  return findDialogByHeading("Delete previous metadata copy?");
}

describe("renderStoragePage() - metadata folder changes", () => {
  // The Notice stub reports each notice through console.debug.
  function spyOnNotices() {
    const spy = vi.spyOn(console, "debug").mockImplementation(() => {});
    return () =>
      spy.mock.calls
        .filter(([tag]) => tag === "[Stub Notice]")
        .map(([, message]) => message as string);
  }

  it("migrates metadata when a vault folder is applied", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = createPlugin();

    renderStoragePage(containerEl, plugin);
    await applyMetadataLocation(containerEl, "rss-meta");

    expect(vi.mocked(plugin.migrateMetadataToVaultLocation)).toHaveBeenCalled();
    expect(plugin.settings.metadataStorageFolder).toBe("rss-meta");
  });

  async function withExistingList(content: string) {
    const plugin = createPlugin();
    await plugin.app.vault.createFolder("rss-meta");
    await plugin.app.vault.adapter.write("rss-meta/data.json", content);
    const containerEl = document.body.appendChild(createDiv());
    renderStoragePage(containerEl, plugin);
    await applyMetadataLocation(containerEl, "rss-meta");
    return { plugin, containerEl };
  }

  it("asks before replacing a feed list in the chosen folder, and names both counts (#2399)", async () => {
    const { plugin } = await withExistingList('{"feeds":[{},{}]}');

    const dialog = findDialogByHeading(REPLACE_LIST_HEADING) as HTMLElement;
    expect(dialog.textContent).toContain("a data.json with 2 feeds");
    expect(dialog.textContent).toContain("current settings with 0 feeds");
    expect(plugin.migrateMetadataToVaultLocation).not.toHaveBeenCalled();
    expect(plugin.settings.metadataStorageMode).toBe("plugin-default");

    clickDialogButton(dialog, "Replace");
    await flushPromises();
    expect(plugin.migrateMetadataToVaultLocation).toHaveBeenCalledTimes(1);
    expect(plugin.settings.metadataStorageFolder).toBe("rss-meta");
  });

  it("also asks when the existing file cannot be read (#2399)", async () => {
    const { plugin } = await withExistingList("{broken");

    const dialog = findDialogByHeading(REPLACE_LIST_HEADING);
    expect(dialog?.textContent).toContain("could not be read");
    expect(plugin.migrateMetadataToVaultLocation).not.toHaveBeenCalled();
  });

  it("replaces nothing when storage becomes blocked while the question is open (#2399)", async () => {
    const { plugin } = await withExistingList('{"feeds":[{}]}');
    Object.assign(plugin, { isStorageWriteBlocked: true });

    clickDialogButton(
      findDialogByHeading(REPLACE_LIST_HEADING) as HTMLElement,
      "Replace",
    );
    await flushPromises();
    expect(plugin.migrateMetadataToVaultLocation).not.toHaveBeenCalled();
    expect(plugin.settings.metadataStorageMode).toBe("plugin-default");
  });

  // Going on would offer to delete the live files as the previous copy.
  it.each(["rss-meta/", "RSS-Meta", "/rss-meta"])(
    "does nothing for the location in use written as %s (#2399)",
    async (spelling) => {
      const containerEl = document.body.appendChild(createDiv());
      const plugin = createPlugin();
      plugin.settings.metadataStorageMode = "vault-location";
      plugin.settings.metadataStorageFolder = "rss-meta";
      await plugin.app.vault.createFolder("rss-meta");
      await plugin.app.vault.adapter.write("rss-meta/data.json", "{}");

      renderStoragePage(containerEl, plugin);
      await applyMetadataLocation(containerEl, spelling);

      expect(document.querySelector(".modal")).toBeNull();
      expect(plugin.migrateMetadataToVaultLocation).not.toHaveBeenCalled();
      expect(plugin.settings.metadataStorageFolder).toBe("rss-meta");
    },
  );

  it("reverts metadata when the vault folder is cleared", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = createPlugin();
    plugin.settings.metadataStorageMode = "vault-location";
    plugin.settings.metadataStorageFolder = "rss-meta";

    renderStoragePage(containerEl, plugin);
    await applyMetadataLocation(containerEl, "");
    clickDialogButton(
      findDialogByHeading(CLEAR_LOCATION_HEADING) as HTMLElement,
      "Move to trash",
    );
    await flushPromises();

    expect(vi.mocked(plugin.revertMetadataToPluginDefault)).toHaveBeenCalled();
    expect(plugin.settings.metadataStorageFolder).toBe(".rss-dashboard-data");
    expect(vi.mocked(plugin.saveSettings)).toHaveBeenCalled();
  });

  // Clearing the field trashes the vault data.json (#919), so it asks first.
  it("asks before clearing the vault location and moves nothing until confirmed", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = createPlugin();
    plugin.settings.metadataStorageMode = "vault-location";
    plugin.settings.metadataStorageFolder = "rss-meta";

    renderStoragePage(containerEl, plugin);
    await applyMetadataLocation(containerEl, "");

    const dialog = findDialogByHeading(CLEAR_LOCATION_HEADING);
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain("rss-meta");
    expect(
      vi.mocked(plugin.revertMetadataToPluginDefault),
    ).not.toHaveBeenCalled();
    expect(plugin.settings.metadataStorageFolder).toBe("rss-meta");
  });

  it("keeps the vault location and data.json when the clear is cancelled", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = createPlugin();
    plugin.settings.metadataStorageMode = "vault-location";
    plugin.settings.metadataStorageFolder = "rss-meta";
    const { vault } = plugin.app;
    await vault.createFolder("rss-meta");
    await vault.create("rss-meta/data.json", "{}");

    renderStoragePage(containerEl, plugin);
    await applyMetadataLocation(containerEl, "");
    clickDialogButton(
      findDialogByHeading(CLEAR_LOCATION_HEADING) as HTMLElement,
      "Cancel",
    );
    await flushPromises();

    expect(
      vi.mocked(plugin.revertMetadataToPluginDefault),
    ).not.toHaveBeenCalled();
    expect(plugin.settings.metadataStorageMode).toBe("vault-location");
    expect(plugin.settings.metadataStorageFolder).toBe("rss-meta");
    expect(await vault.adapter.exists("rss-meta/data.json")).toBe(true);
    expect(findCleanupModal()).toBeNull();
  });

  it("restores the previous location and reports a migration failure", async () => {
    const containerEl = document.body.appendChild(createDiv());
    const plugin = createPlugin();
    vi.mocked(plugin.migrateMetadataToVaultLocation).mockRejectedValueOnce(
      new Error("disk full"),
    );
    const notices = spyOnNotices();
    const ignoreRejection = () => {};
    process.on("unhandledRejection", ignoreRejection);

    try {
      renderStoragePage(containerEl, plugin);
      await applyMetadataLocation(containerEl, "rss-meta");
      await flushPromises();
    } finally {
      process.off("unhandledRejection", ignoreRejection);
    }

    expect(plugin.settings.metadataStorageMode).toBe("plugin-default");
    expect(plugin.settings.metadataStorageFolder).toBe(".rss-dashboard-data");
    expect(notices()).toContain("Metadata storage update failed: disk full");
  });
});
