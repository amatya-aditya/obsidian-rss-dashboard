import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import {
  DEFAULT_SETTINGS,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { loadAndNormalizeSettings } from "../../../src/utils/settings-normalization";
import { renderMediaSettingsTab } from "../../../src/settings/tabs/media-settings-tab";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

function cloneSettings(): RssDashboardSettings {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as RssDashboardSettings;
}

function getSetting(container: HTMLElement, name: string): HTMLElement {
  const setting = Array.from(
    container.querySelectorAll<HTMLElement>(".setting-item"),
  ).find(
    (candidate) =>
      candidate.querySelector(".setting-item-name")?.textContent === name,
  );
  if (!setting) throw new Error(`Setting not found: ${name}`);
  return setting;
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("podcast audio folder setting", () => {
  it("defaults new installs and fills the new setting for existing settings", () => {
    expect(DEFAULT_SETTINGS.media.podcastAudioFolder).toBe(
      "RSS Dashboard/Saved podcasts",
    );
    expect(
      loadAndNormalizeSettings({ media: { podcastTheme: "nord" } }).media,
    ).toMatchObject({
      podcastAudioFolder: "RSS Dashboard/Saved podcasts",
      podcastTheme: "nord",
    });
  });

  it("preserves an existing configured podcast audio folder", () => {
    const loaded = loadAndNormalizeSettings({
      media: { podcastAudioFolder: "My audio archive" },
    });

    expect(loaded.media.podcastAudioFolder).toBe("My audio archive");
  });

  it("offers a path field and folder chooser without moving existing files", async () => {
    const container = document.body.createDiv();
    const settings = cloneSettings();
    const app = App.createMock();
    const plugin = {
      app,
      settings,
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      applyVideoFocusMode: vi.fn(async () => {}),
      applyPodcastChapterMarkers: vi.fn(async () => {}),
      applyPodcastSleepTimerBand: vi.fn(async () => {}),
    };
    renderMediaSettingsTab(container, plugin as never);

    const setting = getSetting(container, "Podcast audio folder");
    const pathInput = setting.querySelector(
      "input[type='text']",
    ) as HTMLInputElement;
    expect(pathInput.value).toBe("RSS Dashboard/Saved podcasts");
    expect(setting.textContent).toContain(
      "Changing this folder does not move existing downloads. Only audio files inside this folder appear in the table below.",
    );
    const chooser = Array.from(setting.querySelectorAll("button")).find(
      (button) => button.textContent === "Choose folder",
    );
    expect(chooser).toBeDefined();

    const folder = await app.vault.createFolder("Recordings");
    chooser?.click();
    const folderChoice = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        ".rss-podcast-folder-choice",
      ),
    ).find((button) => button.textContent === folder.path);
    folderChoice?.click();

    expect(settings.media.podcastAudioFolder).toBe("Recordings");
    expect(pathInput.value).toBe("Recordings");
    expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
  });

  it("puts the path field alone in the control, before the button (#1937)", () => {
    const container = document.body.createDiv();
    const plugin = {
      app: App.createMock(),
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      applyVideoFocusMode: vi.fn(async () => {}),
      applyPodcastChapterMarkers: vi.fn(async () => {}),
      applyPodcastSleepTimerBand: vi.fn(async () => {}),
    };
    renderMediaSettingsTab(container, plugin as never);

    const setting = getSetting(container, "Podcast audio folder");
    const control = setting.querySelector(":scope > .setting-item-control");
    const children = [...(control?.children ?? [])];

    // The stylesheet gives a full-width row's text field the control's width and
    // wraps what follows it, so the field must be a direct child and come before
    // the button.
    expect(setting.classList).toContain("rss-dashboard-settings-full-width");
    expect(children[0]?.tagName).toBe("INPUT");
    expect(children[0]?.getAttribute("type")).toBe("text");
    expect(children[1]?.tagName).toBe("BUTTON");
  });

  it("links to PodNotes as the timestamped podcast notes option", () => {
    const container = document.body.createDiv();
    const plugin = {
      app: App.createMock(),
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      clearPlaybackProgress: vi.fn(async () => 0),
      applyVideoFocusMode: vi.fn(async () => {}),
      applyPodcastChapterMarkers: vi.fn(async () => {}),
      applyPodcastSleepTimerBand: vi.fn(async () => {}),
    };

    renderMediaSettingsTab(container, plugin as never);

    const link = Array.from(
      container.querySelectorAll<HTMLAnchorElement>("a"),
    ).find((candidate) => candidate.textContent === "PodNotes");
    expect(link?.href).toBe("https://podnotes.obsidian.guide/");
    expect(link?.parentElement?.textContent).toContain(
      "Existing option for timestamped notes",
    );
  });
});
