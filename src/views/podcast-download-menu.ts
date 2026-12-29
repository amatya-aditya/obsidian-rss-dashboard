import { Notice, type Menu } from "obsidian";
import type { PodcastDownloadService } from "../services/podcast-download-service";
import type { FeedItem } from "../types/types";
import { markMenuItemDestructive } from "../utils/destructive-menu-item";
import {
  describePodcastAudioAction,
  podcastAudioButtonAction,
  resolvePodcastAudioViewState,
  runPodcastAudioButtonAction,
} from "../components/podcast-audio-state";

/**
 * Adds the episode's audio action to a menu: the Reader's Save menu, or the
 * menu of a row in the player's episode list. The menu is a
 * snapshot of the state at open time, so the entry re-checks that state on
 * activation and refuses a stale click instead of running the wrong action.
 */
export function addPodcastAudioMenuItem(
  menu: Menu,
  service: PodcastDownloadService,
  episode: FeedItem,
): void {
  const state = resolvePodcastAudioViewState(service, episode);
  if (!state || episode.mediaType !== "podcast") return;

  const action = describePodcastAudioAction(state);
  const buttonAction = podcastAudioButtonAction(state);
  menu.addItem((entry) => {
    entry.setTitle(action.title).setIcon(action.icon);
    if (action.destructive) markMenuItemDestructive(entry);
    if (!buttonAction) {
      entry.setDisabled(true);
      return;
    }
    entry.onClick(() => {
      if (resolvePodcastAudioViewState(service, episode) !== state) {
        new Notice("Podcast audio state changed. Reopen the menu.");
        return;
      }
      runPodcastAudioButtonAction(service, episode, buttonAction);
    });
  });
}

/** Downloads every podcast among `items`. Videos cannot be downloaded. */
export function addDownloadAllMenuItem(
  menu: Menu,
  service: PodcastDownloadService,
  items: readonly FeedItem[],
): void {
  if (service.downloadingAll) {
    menu.addItem((entry) =>
      entry
        .setTitle("Stop downloading")
        .setIcon("x")
        .onClick(() => service.cancelAll()),
    );
    return;
  }
  const missing = items.filter(
    (item) =>
      item.mediaType === "podcast" &&
      service.getAudioFileState(item) === "not-downloaded",
  );
  menu.addItem((entry) =>
    entry
      .setTitle("Download all podcasts")
      .setIcon("download")
      .setDisabled(items.length === 0)
      .onClick(() => void downloadAll(service, missing)),
  );
}

async function downloadAll(
  service: PodcastDownloadService,
  missing: readonly FeedItem[],
): Promise<void> {
  const videos =
    "Videos are left out, because YouTube and Twitch do not allow downloads.";
  if (missing.length === 0) {
    new Notice(`No podcasts left to download. ${videos}`);
    return;
  }
  const download = service.downloadAll(missing);
  const count =
    missing.length === 1 ? "1 podcast" : `${missing.length} podcasts`;
  if (service.downloadingAll) {
    new Notice(`Downloading ${count}. Keep Obsidian open. ${videos}`);
  }
  const saved = await download;
  if (saved === null) return;
  const copies = saved > 0 ? " They may not sync to other devices." : "";
  new Notice(`Downloaded ${saved} of ${count} to this device.${copies}`);
}
