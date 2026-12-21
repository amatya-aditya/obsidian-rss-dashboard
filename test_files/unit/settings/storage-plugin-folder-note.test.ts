import { beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import {
  DEFAULT_SETTINGS,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { renderStorageSettingsTab } from "../../../src/settings/tabs/storage-settings-tab";
import { PLUGIN_FOLDER_NO_SYNC_NOTE } from "../../../src/settings/tabs/storage-settings-sections";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import type RssDashboardPlugin from "../../../main";

const PLUGIN_DIR = ".obsidian/plugins/rss-dashboard";

function settingDescription(containerEl: HTMLElement, name: string): string {
  const match = Array.from(containerEl.querySelectorAll(".setting-item")).find(
    (el) => el.querySelector(".setting-item-name")?.textContent === name,
  );
  if (!match) {
    throw new Error(`Setting not found: ${name}`);
  }
  return match.querySelector(".setting-item-description")?.textContent ?? "";
}

function render(
  overrides: Partial<RssDashboardSettings>,
  metadataPath: string,
) {
  const plugin = {
    app: obsidian.App.createMock(),
    manifest: { id: "rss-dashboard", dir: PLUGIN_DIR },
    settingTab: { display: vi.fn() },
    settings: {
      ...(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as RssDashboardSettings),
      ...overrides,
    },
    saveSettings: vi.fn(async () => {}),
    getActiveDashboardView: vi.fn(async () => null),
    getOrphanedUserStatePath: vi.fn(async () => null),
    getMetadataFilePath: vi.fn(() => metadataPath),
    checkStorageHealth: vi.fn(async () => ({
      kind: "unavailable" as const,
      reason: "Not exercised here.",
    })),
    getStorageStatus: vi.fn(() => ({
      mode: "vault-shards-v2" as const,
      folder: "x",
      shardCount: 0,
      feedCount: 0,
      migrationReady: false,
      lastRepairResult: "Not yet run",
    })),
    getUnloadedShardFeedCount: vi.fn(() => 0),
  } as unknown as RssDashboardPlugin;
  const containerEl = document.createElement("div");
  document.body.appendChild(containerEl);
  renderStorageSettingsTab(containerEl, plugin);
  return containerEl;
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
});

describe("Storage tab plugin-folder sync note", () => {
  it("shows the note for storage and metadata paths inside the plugin folder", () => {
    const el = render(
      {
        storageFolder: `${PLUGIN_DIR}/data/feeds`,
        metadataStorageFolder: `${PLUGIN_DIR}/data`,
      },
      `${PLUGIN_DIR}/data/data.json`,
    );
    expect(settingDescription(el, "Feed storage folder")).toContain(
      PLUGIN_FOLDER_NO_SYNC_NOTE,
    );
    expect(settingDescription(el, "Metadata data.json location")).toContain(
      PLUGIN_FOLDER_NO_SYNC_NOTE,
    );
  });

  it("omits the note when the metadata location is empty, since the top-level data.json syncs", () => {
    const el = render(
      { storageFolder: `${PLUGIN_DIR}/data/feeds`, metadataStorageFolder: "" },
      `${PLUGIN_DIR}/data.json`,
    );
    expect(settingDescription(el, "Metadata data.json location")).not.toContain(
      PLUGIN_FOLDER_NO_SYNC_NOTE,
    );
    expect(settingDescription(el, "Feed storage folder")).toContain(
      PLUGIN_FOLDER_NO_SYNC_NOTE,
    );
  });

  it("omits the note for the default hidden vault folders", () => {
    const el = render(
      {
        storageFolder: ".rss-dashboard-data/feeds",
        metadataStorageFolder: "",
      },
      `${PLUGIN_DIR}/data.json`,
    );
    expect(settingDescription(el, "Feed storage folder")).not.toContain(
      PLUGIN_FOLDER_NO_SYNC_NOTE,
    );
  });

  it("matches a plugin-folder path under another config folder name", () => {
    const el = render(
      { storageFolder: ".config-b/plugins/rss-dashboard/data/feeds" },
      "x/data.json",
    );
    expect(settingDescription(el, "Feed storage folder")).toContain(
      PLUGIN_FOLDER_NO_SYNC_NOTE,
    );
  });

  it("omits the note for a vault folder that merely contains the plugin folder's name", () => {
    const el = render(
      {
        storageFolder: "Notes/plugins/rss-dashboard/feeds",
        metadataStorageFolder: "Notes/.obsidian/plugins/rss-dashboard",
      },
      "Notes/.obsidian/plugins/rss-dashboard/data.json",
    );
    expect(settingDescription(el, "Feed storage folder")).not.toContain(
      PLUGIN_FOLDER_NO_SYNC_NOTE,
    );
    expect(settingDescription(el, "Metadata data.json location")).not.toContain(
      PLUGIN_FOLDER_NO_SYNC_NOTE,
    );
  });

  it("omits the note for visible vault folders", () => {
    const el = render(
      {
        storageFolder: "rss-dashboard-data/feeds",
        metadataStorageFolder: "rss-dashboard-data",
      },
      "rss-dashboard-data/data.json",
    );
    expect(settingDescription(el, "Feed storage folder")).not.toContain(
      PLUGIN_FOLDER_NO_SYNC_NOTE,
    );
    expect(settingDescription(el, "Metadata data.json location")).not.toContain(
      PLUGIN_FOLDER_NO_SYNC_NOTE,
    );
  });
});
