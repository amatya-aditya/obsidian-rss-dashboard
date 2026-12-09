import { Notice, type Menu } from "obsidian";
import type { PodcastDownloadService } from "../services/podcast-download-service";
import type { FeedItem } from "../types/types";
import { markMenuItemDestructive } from "../utils/destructive-menu-item";
import {
  describePodcastAudioAction,
  resolvePodcastAudioViewState,
  runPodcastAudioButtonAction,
  type PodcastAudioButtonAction,
  type PodcastAudioViewState,
} from "../components/podcast-audio-state";

const stateActions: Partial<
  Record<PodcastAudioViewState, PodcastAudioButtonAction>
> = {
  "not-downloaded": "download",
  downloading: "cancel",
  available: "delete",
  "deletion-pending": "undo",
};

/**
 * Adds the episode's audio action to the Reader's Save menu. The menu is a
 * snapshot of the state at open time, so the entry re-checks that state on
 * activation and refuses a stale click instead of running the wrong action.
 */
export function addPodcastAudioMenuItem(
  menu: Menu,
  service: PodcastDownloadService,
  episode: FeedItem,
): void {
  const state = resolvePodcastAudioViewState(service, episode);
  if (!state) return;

  const action = describePodcastAudioAction(state);
  const buttonAction = stateActions[state];
  menu.addItem((entry) => {
    entry.setTitle(action.title).setIcon(action.icon);
    if (action.destructive) markMenuItemDestructive(entry);
    if (!buttonAction) {
      entry.setDisabled(true);
      return;
    }
    entry.onClick(() => {
      if (resolvePodcastAudioViewState(service, episode) !== state) {
        new Notice("Podcast audio state changed. Reopen the save menu.");
        return;
      }
      runPodcastAudioButtonAction(service, episode, buttonAction);
    });
  });
}
