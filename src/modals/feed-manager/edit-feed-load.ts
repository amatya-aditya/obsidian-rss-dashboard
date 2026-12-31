import type { FeedEncoding } from "../../types/types";
import type { EditFeedPlugin } from "./edit-feed-plugin";
import type { FeedResultLine } from "./feed-result-line";
import {
  getDefaultFolderForResolvedFeed,
  resolveAndLoadPreview,
  shouldAutoAssignFolder,
} from "./feed-preview-loader";
import type { FeedPreviewLoadResult } from "./feed-preview-loader";

/**
 * The modal state and DOM the Load action reads and writes. The modal builds
 * it per call with accessors, so each read sees the modal's current field.
 */
export interface EditFeedLoadHost {
  plugin: EditFeedPlugin;
  url: string;
  title: string;
  folder: string;
  readonly feedEncoding: FeedEncoding;
  readonly loadBtn: HTMLButtonElement;
  readonly urlInput?: HTMLInputElement;
  readonly titleInput?: HTMLInputElement;
  readonly folderInput?: HTMLInputElement;
  readonly resultLine: FeedResultLine;
}

export async function loadEditFeed(host: EditFeedLoadHost): Promise<void> {
  beginLoading(host);

  try {
    const preview = await resolveAndLoadPreview(host.url, {
      corsProxyEnabled: host.plugin?.settings?.corsProxyEnabled,
      corsProxyUrl: host.plugin?.settings?.corsProxyUrl,
      feedEncoding: host.feedEncoding,
    });

    applyPreviewFields(host, preview);
    host.resultLine.showLoaded(preview);

    if (host.urlInput) {
      host.urlInput.addClass("loaded");
    }

    autoAssignFolderForPreview(host, preview);
  } catch (e) {
    console.error("Feed load error:", e);
    host.resultLine.showError(e instanceof Error ? e.message : String(e));
  } finally {
    // Reset loading state
    host.loadBtn.removeClass("loading");
    host.loadBtn.disabled = false;
  }
}

function beginLoading(host: EditFeedLoadHost): void {
  host.loadBtn.addClass("loading");
  host.loadBtn.disabled = true;
  host.resultLine.showLoading();
}

function applyPreviewFields(
  host: EditFeedLoadHost,
  preview: FeedPreviewLoadResult,
): void {
  host.url = preview.finalUrl;
  if (host.urlInput) host.urlInput.value = host.url;

  host.title = preview.title;
  if (host.titleInput) host.titleInput.value = host.title;
}

function autoAssignFolderForPreview(
  host: EditFeedLoadHost,
  preview: FeedPreviewLoadResult,
): void {
  const currentFolder = host.folderInput?.value || "";
  if (
    host.folderInput &&
    shouldAutoAssignFolder(currentFolder, host.plugin?.settings?.media)
  ) {
    const nextFolder = getDefaultFolderForResolvedFeed(
      preview,
      host.plugin?.settings?.media,
    );
    host.folder = nextFolder;
    host.folderInput.value = nextFolder;
  }
}
