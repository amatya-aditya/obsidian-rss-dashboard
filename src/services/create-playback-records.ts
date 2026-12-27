import { Platform, type App } from "obsidian";
import type { FeedItem, RssDashboardSettings } from "../types/types";
import { resolveSavedTemplateForArticle } from "../utils/saved-template-utils";
import type { ArticleSaver } from "./article-saver";
import { FinishedItems } from "./finished-items";
import { FinishedMediaNotes } from "./finished-media-notes";
import { PlaybackRecords } from "./playback-records";
import { PlayingTimeService } from "./playing-time-service";
import { resolveMetadataFolder } from "./storage-defaults";
import { loadOrCreateDeviceId } from "./user-state-journal";

export interface PlaybackRecordsHost {
  app: App;
  getSettings: () => RssDashboardSettings;
  isReadOnly: () => boolean;
  getArticleSaver: () => ArticleSaver;
  /** Stores that the item has a saved note. */
  onArticleSaved: (item: FeedItem) => Promise<void>;
}

/** "Windows 3f2a": two computers of one kind still get a name each. */
function deviceName(deviceId: string): string {
  const system = Platform.isIosApp
    ? Platform.isTablet
      ? "iPad"
      : "iPhone"
    : Platform.isAndroidApp
      ? "Android"
      : Platform.isMacOS
        ? "Mac"
        : Platform.isWin
          ? "Windows"
          : "Linux";
  return `${system} ${deviceId.slice(-4)}`;
}

export function createPlaybackRecords({
  app,
  getSettings,
  isReadOnly,
  getArticleSaver,
  onArticleSaved,
}: PlaybackRecordsHost): PlaybackRecords {
  const time = new PlayingTimeService(app, {
    getMetadataFolder: () =>
      resolveMetadataFolder(getSettings().metadataStorageFolder),
    getDeviceId: () => loadOrCreateDeviceId(app),
    isEnabled: () => getSettings().media.countPlayingTime === true,
    isReadOnly,
  });
  const notes = new FinishedMediaNotes(app, {
    getSettings,
    isReadOnly,
    getDeviceName: () => deviceName(loadOrCreateDeviceId(app)),
    findNote: (item) => getArticleSaver().findSavedArticleFile(item),
    saveNote: async (item) => {
      const { feeds, articleSaving } = getSettings();
      const file = await getArticleSaver().saveArticleWithContentPolicy(
        item,
        undefined,
        undefined,
        resolveSavedTemplateForArticle(
          item,
          feeds,
          articleSaving.savedTemplates ?? [],
          articleSaving.globalDefaultTemplateId,
        ),
      );
      if (file) {
        item.saved = true;
        item.savedFilePath = file.path;
        await onArticleSaved(item);
      }
      return file;
    },
  });
  return new PlaybackRecords(time, notes, new FinishedItems(app), getSettings);
}
