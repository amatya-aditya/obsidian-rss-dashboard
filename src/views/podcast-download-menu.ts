import { Notice, type Menu } from "obsidian";
import type {
  PodcastAudioFileState,
  PodcastDownloadService,
} from "../services/podcast-download-service";
import type { FeedItem } from "../types/types";
import { markMenuItemDestructive } from "../utils/destructive-menu-item";

type AudioMenuState =
  | PodcastAudioFileState
  | "downloading"
  | "canceling"
  | "saving"
  | "unavailable";

function getAudioMenuState(
  service: PodcastDownloadService,
  episode: FeedItem,
): AudioMenuState {
  const progress = service.getDownloadProgress(episode);
  if (progress?.canceling) return "canceling";
  if (progress?.saving) return "saving";
  if (progress) return "downloading";

  const fileState = service.getAudioFileState(episode);
  if (
    fileState === "not-downloaded" &&
    !episode.audioUrl &&
    !episode.enclosure?.url
  ) {
    return "unavailable";
  }
  return fileState;
}

interface AudioMenuAction {
  title: string;
  icon: string;
  run?: (service: PodcastDownloadService, episode: FeedItem) => void;
}

const audioMenuActions: Record<
  Exclude<AudioMenuState, "unavailable">,
  AudioMenuAction
> = {
  "not-downloaded": {
    title: "Download podcast audio",
    icon: "download",
    run: (service, episode) => void service.downloadEpisode(episode),
  },
  available: {
    title: "Delete downloaded audio",
    icon: "trash-2",
    run: (service, episode) => void service.queueDeleteEpisode(episode),
  },
  "deletion-pending": {
    title: "Undo delete",
    icon: "rotate-ccw",
    run: (service, episode) => service.undoDeleteEpisode(episode),
  },
  downloading: {
    title: "Cancel download",
    icon: "x",
    run: (service, episode) => service.cancelDownload(episode),
  },
  canceling: { title: "Canceling download…", icon: "x" },
  saving: { title: "Saving podcast audio…", icon: "save" },
};

export function addPodcastAudioMenuItem(
  menu: Menu,
  service: PodcastDownloadService,
  episode: FeedItem,
): void {
  const state = getAudioMenuState(service, episode);
  if (state === "unavailable") return;
  const { title, icon, run } = audioMenuActions[state];
  menu.addItem((entry) => {
    entry.setTitle(title).setIcon(icon);
    if (state === "available") markMenuItemDestructive(entry);
    if (!run) {
      entry.setDisabled(true);
      return;
    }
    entry.onClick(() => {
      if (getAudioMenuState(service, episode) !== state) {
        new Notice("Podcast audio state changed. Reopen the save menu.");
        return;
      }
      run(service, episode);
    });
  });
}
