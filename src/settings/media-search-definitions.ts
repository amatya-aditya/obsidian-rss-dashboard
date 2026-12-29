/** Native Media settings page: every Media preference, searchable. */
import { Notice } from "obsidian";
import type {
  App,
  Setting,
  SettingDefinition,
  SettingDefinitionGroup,
  SettingDefinitionPage,
} from "obsidian";
import { VaultFolderSuggest } from "../components/folder-suggest";
import { DEFAULT_HISTORY_FOLDER } from "../services/finished-media-notes";
import { DEFAULT_SETTINGS } from "../types/types";
import type { MediaSettings, PodcastTheme } from "../types/types";
import { ConfirmActionModal } from "./modals/settings-modals";
import { settingsUiCompatibility } from "./settings-ui-compat";
import {
  createRowBuilders,
  writeBoundValue,
  type Binding,
  type RowBuilders,
  type SettingsWriteState,
} from "./setting-rows";
import {
  addPodcastFolderControls,
  addRetentionDaysField,
  DOWNLOADED_PODCASTS_HELPER,
  mountDownloadedPodcasts,
  type DownloadedPodcastsPlugin,
} from "./tabs/downloaded-podcasts-section";

export type MediaSettingsPagePlugin = DownloadedPodcastsPlugin &
  SettingsWriteState & {
    app: App;
    saveSettings(): Promise<void>;
    clearPlaybackProgress(): Promise<number>;
    getActiveReaderView?(): Promise<{
      updatePodcastTheme: (theme: PodcastTheme) => void;
    } | null>;
    applyVideoFocusMode(hide: boolean): Promise<void>;
    applyPodcastChapterMarkers(enabled: boolean): Promise<void>;
    applyPodcastSleepTimerBand(enabled: boolean): Promise<void>;
  };

/** Lets the folder and days rows redraw the list drawn by another row. */
interface ListHandle {
  refresh(): void;
}

type MediaKey = keyof MediaSettings;

/** A media.* value that is applied to open views, then saved. */
function mediaBinding(
  key: MediaKey,
  apply?: (
    plugin: MediaSettingsPagePlugin,
    value: boolean,
  ) => Promise<void> | void,
): Binding<MediaSettingsPagePlugin> {
  return {
    read: (plugin) => plugin.settings.media[key] ?? DEFAULT_SETTINGS.media[key],
    write: async (plugin, value) => {
      (plugin.settings.media as unknown as Record<string, unknown>)[key] =
        value;
      await apply?.(plugin, value as boolean);
      await plugin.saveSettings();
    },
  };
}

/** A switch whose key is stored only once the user has changed it. */
function optionalToggle(
  key:
    | "startNextInQueue"
    | "askAboutAutoQueue"
    | "countPlayingTime"
    | "writeHistoryNote"
    | "saveNoteWhenFinished",
  whenAbsent: boolean,
): Binding<MediaSettingsPagePlugin> {
  return {
    read: (plugin) => plugin.settings.media[key] ?? whenAbsent,
    write: async (plugin, value) => {
      plugin.settings.media[key] = value as boolean;
      await plugin.saveSettings();
    },
  };
}

const BINDINGS: Record<string, Binding<MediaSettingsPagePlugin>> = {
  "media.rememberPlaybackProgress": mediaBinding("rememberPlaybackProgress"),
  "media.youtubeFocusMode": mediaBinding("youtubeFocusMode", (plugin, hide) =>
    plugin.applyVideoFocusMode(hide),
  ),
  "media.startNextInQueue": optionalToggle("startNextInQueue", true),
  "media.askAboutAutoQueue": optionalToggle("askAboutAutoQueue", true),
  "media.countPlayingTime": optionalToggle("countPlayingTime", false),
  "media.writeHistoryNote": optionalToggle("writeHistoryNote", false),
  "media.saveNoteWhenFinished": optionalToggle("saveNoteWhenFinished", false),
  "media.defaultPlaySpeed": {
    // Dropdown values are strings; the speed is stored as a number.
    read: (plugin) => String(plugin.settings.media.defaultPlaySpeed ?? 1),
    write: async (plugin, value) => {
      plugin.settings.media.defaultPlaySpeed = Number(value);
      await plugin.saveSettings();
    },
  },
  "media.showPodcastChapterMarkers": mediaBinding(
    "showPodcastChapterMarkers",
    (plugin, enabled) => plugin.applyPodcastChapterMarkers(enabled),
  ),
  "media.showPodcastSleepTimerBand": mediaBinding(
    "showPodcastSleepTimerBand",
    (plugin, enabled) => plugin.applyPodcastSleepTimerBand(enabled),
  ),
  "media.podcastTheme": {
    read: (plugin) => plugin.settings.media.podcastTheme,
    write: async (plugin, value) => {
      const theme = value as PodcastTheme;
      plugin.settings.media.podcastTheme = theme;
      await plugin.saveSettings();
      const readerView = await plugin.getActiveReaderView?.();
      readerView?.updatePodcastTheme(theme);
    },
  },
  "media.enableApplePodcastsOpen": mediaBinding("enableApplePodcastsOpen"),
  "media.podcastDownloadAutoDelete": {
    read: (plugin) => plugin.settings.media.podcastDownloadAutoDelete === true,
    write: async (plugin, value) => {
      plugin.settings.media.podcastDownloadAutoDelete = value as boolean;
      await plugin.saveSettings();
      // Turning the rule on expires what is already old without a restart.
      plugin.podcastDownloadRetention?.sweep();
    },
    updatesRows: true,
  },
};

export function isMediaSettingKey(key: string): boolean {
  return key.startsWith("media.");
}

export function readMediaSettingValue(
  plugin: MediaSettingsPagePlugin,
  key: string,
): unknown {
  return BINDINGS[key]?.read(plugin);
}

/** Returns true when the change affects how other rows are drawn. */
export function writeMediaSettingValue(
  plugin: MediaSettingsPagePlugin,
  key: string,
  value: unknown,
): Promise<boolean> {
  return writeBoundValue(BINDINGS, plugin, key, value);
}

async function confirmAndClearProgress(
  plugin: MediaSettingsPagePlugin,
): Promise<void> {
  const confirm = new ConfirmActionModal(plugin.app, {
    title: "Clear saved playback progress?",
    message:
      "Remove every remembered podcast and video resume position. This cannot be undone.",
    confirmLabel: "Clear progress",
  });
  confirm.open();
  if (!(await confirm.waitForClose())) return;
  // Storage can become blocked while the confirmation is open.
  if (plugin.isStorageWriteBlocked) return;
  const clearedCount = await plugin.clearPlaybackProgress();
  new Notice(
    clearedCount > 0
      ? `Cleared saved playback progress for ${clearedCount} item${clearedCount === 1 ? "" : "s"}.`
      : "No saved playback progress was found.",
  );
}

function addHistoryFolderField(
  setting: Setting,
  plugin: MediaSettingsPagePlugin,
  disabled: boolean,
): void {
  setting.addText((text) => {
    text
      .setPlaceholder(DEFAULT_HISTORY_FOLDER)
      .setValue(plugin.settings.media.historyNoteFolder ?? "")
      .setDisabled(disabled)
      .onChange(async (value) => {
        plugin.settings.media.historyNoteFolder = value;
        await plugin.saveSettings();
      });
    new VaultFolderSuggest(plugin.app, text.inputEl);
  });
}

function createQueueGroup(
  plugin: MediaSettingsPagePlugin,
  { toggle, custom }: RowBuilders,
): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "Queue",
    items: [
      toggle(
        "Start the next item automatically",
        "When a podcast or video finishes, play the next item in the queue",
        "media.startNextInQueue",
      ),
      toggle(
        "Ask about the queue after adding a feed",
        "When you add a podcast or video feed in Discover, ask whether its new items go to your queue",
        "media.askAboutAutoQueue",
      ),
      toggle(
        "Count playing time",
        "Count hours listened and watched for the Statistics page in the queue menu. The numbers are saved in your vault, and the plugin sends them nowhere. If you sync your vault, your sync service copies them to your other devices",
        "media.countPlayingTime",
      ),
      toggle(
        "Write a history note",
        "Add one line for each finished podcast or video. Each device writes its own note, and a new one each month. Open it with History note in the queue menu",
        "media.writeHistoryNote",
      ),
      custom(
        "History note folder",
        "Where the history notes go",
        (setting, disabled) => addHistoryFolderField(setting, plugin, disabled),
      ),
      toggle(
        "Save a note when something finishes",
        "Save each finished podcast or video with its template, and add the finish date and length as properties",
        "media.saveNoteWhenFinished",
      ),
    ],
  };
}

function createPlaybackGroup(
  plugin: MediaSettingsPagePlugin,
  { toggle, custom }: RowBuilders,
): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "Playback progress",
    items: [
      toggle(
        "Remember playback progress",
        "Save and restore podcast and video playback position across reader and plugin restarts",
        "media.rememberPlaybackProgress",
      ),
      // An action, not a preference.
      {
        ...custom(
          "Clear saved playback progress",
          "Remove all remembered podcast and video resume positions stored by the plugin",
          (setting, disabled) => {
            setting.addButton((button) => {
              button
                .setButtonText("Clear progress")
                .setDisabled(disabled)
                .onClick(() => void confirmAndClearProgress(plugin));
              settingsUiCompatibility.markDestructive(button);
            });
          },
        ),
        searchable: false,
      },
    ],
  };
}

function createVideoGroup({ toggle }: RowBuilders): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "Video player",
    items: [
      toggle(
        "Video focus mode",
        "Show only the video for YouTube videos and Twitch VODs: hide the description, related videos, watch link and source line. The stored description is kept for search and saved notes.",
        "media.youtubeFocusMode",
      ),
    ],
  };
}

function createPodcastGroup({
  toggle,
  dropdown,
}: RowBuilders): SettingDefinitionGroup {
  return {
    type: "group",
    heading: "Podcast player",
    items: [
      dropdown(
        "Default play speed",
        "Default playback speed for podcast episodes",
        "media.defaultPlaySpeed",
        Object.fromEntries(
          ["0.75", "1", "1.25", "1.5", "1.75", "2", "2.5", "3"].map((speed) => [
            speed,
            `${speed}x`,
          ]),
        ),
      ),
      toggle(
        "Show chapter markers on the seek bar",
        "Markers appear for episodes whose description lists timestamps in a recognized form. Many shows list none, so most episodes have no markers.",
        "media.showPodcastChapterMarkers",
      ),
      toggle(
        "Show the sleep timer band on the seek bar",
        "While a sleep timer is running, the band previews the audio that will play before it stops. Turning this off leaves the timer itself unchanged.",
        "media.showPodcastSleepTimerBand",
      ),
      dropdown(
        "Player theme",
        "Choose a visual theme for the podcast player",
        "media.podcastTheme",
        {
          obsidian: "Default",
          minimal: "Minimal",
          gradient: "Gradient",
          spotify: "Spotify",
          nord: "Nord",
          dracula: "Dracula",
          solarized: "Solarized dark",
          catppuccin: "Catppuccin mocha",
          gruvbox: "Gruvbox",
          tokyonight: "Tokyo night",
        },
      ),
      toggle(
        "Apple podcast links",
        "Apple podcast links show in a podcast's open menu. Off by default.",
        "media.enableApplePodcastsOpen",
      ),
    ],
  };
}

function createDownloadsGroup(
  plugin: MediaSettingsPagePlugin,
  { toggle, custom }: RowBuilders,
  list: ListHandle,
): SettingDefinitionGroup {
  const refreshList = (): void => list.refresh();
  return {
    type: "group",
    heading: "Podcast downloads",
    items: [
      custom(
        "Podcast audio folder",
        DOWNLOADED_PODCASTS_HELPER,
        (setting, disabled) => {
          setting.setClass("rss-dashboard-media-folder-row");
          addPodcastFolderControls(setting, plugin, disabled, refreshList);
        },
      ),
      toggle(
        "Automatically delete downloads",
        "Delete podcast audio automatically once it has been on this device longer than the days below. Only audio this device recorded a download for is aged, and an episode you keep is never deleted automatically.",
        "media.podcastDownloadAutoDelete",
      ),
      custom(
        "Days to keep downloads",
        "Audio older than this many days moves to the trash when Obsidian closes. Between 1 and 365 days.",
        (setting, disabled) =>
          addRetentionDaysField(setting, plugin, disabled, refreshList),
        plugin.settings.media.podcastDownloadAutoDelete === true
          ? undefined
          : "Automatically delete downloads is off.",
      ),
    ],
  };
}

function createDownloadedGroup(
  plugin: MediaSettingsPagePlugin,
  list: ListHandle,
): SettingDefinitionGroup[] {
  const service = plugin.podcastDownloadService;
  if (!service) return [];
  const name = "Downloaded podcasts";
  return [
    {
      type: "group",
      heading: name,
      items: [
        {
          name,
          searchable: false,
          render: (setting: Setting) => {
            setting.settingEl.empty();
            setting.settingEl.removeClass("setting-item");
            // The reviewed class carries the list's pane-width container.
            const host = setting.settingEl.createDiv({
              cls: "rss-dashboard-media-downloads rss-dashboard-settings-reviewed rss-dashboard-downloads-section",
            });
            const view = mountDownloadedPodcasts(host, plugin, service);
            list.refresh = () => view.refresh();
            return () => view.cleanup();
          },
        },
      ],
    },
  ];
}

function renderYouTubeTerms(setting: Setting): void {
  setting.setName("YouTube terms of service");
  setting.descEl.createSpan({
    text: "This plugin uses the YouTube IFrame API for video playback. By using this feature, you agree to be bound by the ",
  });
  setting.descEl.createEl("a", {
    text: "YouTube terms of service",
    href: "https://www.youtube.com/t/terms",
    attr: { target: "_blank", rel: "noopener noreferrer" },
  });
  setting.descEl.createSpan({
    text: ". Playing a video in the reader also contacts Obsidian's embed host (releases.obsidian.md) with the video ID.",
  });
}

function createServicesGroup(): SettingDefinitionGroup {
  const terms: SettingDefinition = {
    name: "YouTube terms of service",
    searchable: false,
    render: renderYouTubeTerms,
  };
  return { type: "group", heading: "Third-party services", items: [terms] };
}

export function createMediaSettingsPage(
  plugin: MediaSettingsPagePlugin,
): SettingDefinitionPage {
  const rows = createRowBuilders(plugin);
  const list: ListHandle = { refresh: () => {} };
  return {
    type: "page",
    name: "Media",
    items: [
      createPlaybackGroup(plugin, rows),
      createQueueGroup(plugin, rows),
      createVideoGroup(rows),
      createPodcastGroup(rows),
      createDownloadsGroup(plugin, rows, list),
      ...createDownloadedGroup(plugin, list),
      createServicesGroup(),
    ],
  };
}
