import { beforeEach, describe, expect, it, vi } from "vitest";
import { Setting } from "obsidian";
import type { SettingDefinitionRender } from "obsidian";
import {
  createMediaSettingsPage,
  writeMediaSettingValue,
  type MediaSettingsPagePlugin,
} from "../../../src/settings/media-search-definitions";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { mediaPageGroups } from "./render-media-page";

installObsidianDomPolyfills();

/** Group, name, and the stored value the row edits (custom rows have no key). */
const INVENTORY: [string, string, string][] = [
  [
    "Playback progress",
    "Remember playback progress",
    "rememberPlaybackProgress",
  ],
  ["Queue", "Start the next item automatically", "startNextInQueue"],
  ["Queue", "Ask about the queue after adding a feed", "askAboutAutoQueue"],
  ["Queue", "Count playing time", "countPlayingTime"],
  ["Queue", "Write a history note", "writeHistoryNote"],
  ["Queue", "History note folder", "historyNoteFolder"],
  ["Queue", "Save a note when something finishes", "saveNoteWhenFinished"],
  ["Video player", "Video focus mode", "youtubeFocusMode"],
  ["Podcast player", "Default play speed", "defaultPlaySpeed"],
  [
    "Podcast player",
    "Show chapter markers on the seek bar",
    "showPodcastChapterMarkers",
  ],
  [
    "Podcast player",
    "Show the sleep timer band on the seek bar",
    "showPodcastSleepTimerBand",
  ],
  ["Podcast player", "Player theme", "podcastTheme"],
  ["Podcast player", "Apple podcast links", "enableApplePodcastsOpen"],
  ["Podcast downloads", "Podcast audio folder", "podcastAudioFolder"],
  [
    "Podcast downloads",
    "Automatically delete downloads",
    "podcastDownloadAutoDelete",
  ],
  [
    "Podcast downloads",
    "Days to keep downloads",
    "podcastDownloadRetentionDays",
  ],
];

/** Stored under `media`, but edited on the Storage and Tags tabs. */
const EDITED_ELSEWHERE = [
  "defaultMastodonFolder",
  "defaultYouTubeFolder",
  "defaultVideoTag",
  "defaultVideoTags",
  "defaultYouTubeTag",
  "defaultYouTubeTags",
  "defaultPodcastFolder",
  "defaultPodcastTags",
  "defaultRssFolder",
  "defaultRssTag",
  "defaultRssTags",
  "defaultSmallwebFolder",
  "defaultSmallwebTag",
  "defaultSmallwebTags",
  "defaultMastodonTag",
  "defaultMastodonTags",
];

function createPlugin(overrides: Record<string, unknown> = {}) {
  return {
    app: {},
    settings: { media: { ...DEFAULT_SETTINGS.media }, feeds: [] },
    isStorageWriteBlocked: false,
    isReadOnlyStorage: false,
    podcastDownloadService: {},
    saveSettings: vi.fn(async () => {}),
    applyVideoFocusMode: vi.fn(async () => {}),
    ...overrides,
  };
}

// A flat view of the row union: the assertions read whichever fields exist.
interface Row {
  name: string;
  searchable?: unknown;
  desc?: string;
  control?: { key: string; disabled?: boolean };
  render?: SettingDefinitionRender["render"];
}

function rows(plugin: ReturnType<typeof createPlugin>): [string, Row][] {
  return mediaPageGroups(plugin as unknown as MediaSettingsPagePlugin).flatMap(
    (group) =>
      (group.items ?? []).map(
        (item) => [group.heading as string, item as Row] as [string, Row],
      ),
  );
}

describe("Media page definitions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    document.body.empty();
  });

  it("is a page named Media with one searchable row per preference, in its group", () => {
    const plugin = createPlugin();

    expect(
      createMediaSettingsPage(plugin as unknown as MediaSettingsPagePlugin)
        .name,
    ).toBe("Media");
    const searchable = rows(plugin).filter(
      ([, row]) => row.searchable !== false,
    );
    expect(searchable.map(([group, row]) => [group, row.name])).toEqual(
      INVENTORY.map(([group, name]) => [group, name]),
    );
    for (const [, row] of searchable) {
      const stored = INVENTORY.find(([, name]) => name === row.name)?.[2];
      if (row.control) expect(row.control.key).toBe(`media.${stored}`);
    }
  });

  it("accounts for every stored media value, so a new one needs a row", () => {
    expect(
      [...INVENTORY.map(([, , key]) => key), ...EDITED_ELSEWHERE].sort(),
    ).toEqual(
      expect.arrayContaining(Object.keys(DEFAULT_SETTINGS.media).sort()),
    );
  });

  it("keeps the action, list and terms rows out of Settings search", () => {
    expect(
      rows(createPlugin())
        .filter(([, row]) => row.searchable === false)
        .map(([, row]) => row.name),
    ).toEqual([
      "Clear saved playback progress",
      "Downloaded podcasts",
      "YouTube terms of service",
    ]);
  });

  it.each([
    [true, "vault storage is read-only"],
    [false, "synced files are arriving"],
  ])(
    "locks every preference while storage is blocked (read-only: %s)",
    async (isReadOnlyStorage, reason) => {
      const plugin = createPlugin({
        isStorageWriteBlocked: true,
        isReadOnlyStorage,
      });

      for (const [, row] of rows(plugin)) {
        if (row.searchable === false) continue;
        expect(row.desc).toContain(reason);
        if (row.control) expect(row.control.disabled).toBe(true);
      }
      await writeMediaSettingValue(
        plugin as unknown as MediaSettingsPagePlugin,
        "media.youtubeFocusMode",
        true,
      );
      expect(plugin.settings.media.youtubeFocusMode).toBe(false);
      expect(plugin.saveSettings).not.toHaveBeenCalled();
    },
  );

  it("saves nothing from a folder field drawn before storage became blocked", () => {
    const plugin = createPlugin({ app: { vault: {} } });
    const folder = rows(plugin).find(
      ([, row]) => row.name === "Podcast audio folder",
    )?.[1];
    const setting = new Setting(document.body.appendChild(createDiv()));
    folder?.render?.(
      setting,
      {} as Parameters<SettingDefinitionRender["render"]>[1],
    );
    const input = setting.settingEl.querySelector("input")!;
    const stored = input.value;

    plugin.isStorageWriteBlocked = true;
    input.value = "Elsewhere";
    input.dispatchEvent(new Event("input"));

    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(input.value).toBe(stored);
  });
});
