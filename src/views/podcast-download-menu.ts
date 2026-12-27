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
