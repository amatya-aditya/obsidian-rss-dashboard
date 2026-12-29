import { Notice } from "obsidian";
import type { FeedItem, RssDashboardSettings } from "../types/types";
import type { FullArticleFetchResult } from "../utils/fetch-helpers";
import { fetchFullArticleContentWithOutcome } from "../utils/full-article-fetch";
import { clearFetchFailure } from "../utils/full-article-fetch-failure";
import { persistFetchedPageImage } from "../utils/reader-article-fetch";
import { getOpenableHttpHref } from "../utils/url-utils";

const UNFETCHED_BANNER_TEXT =
  "This is a cached preview from the starred.json import";
const FAILED_BANNER_TEXT =
  "The last attempt to fetch article content failed. Showing the cached preview from the starred.json import";

/**
 * Cached-preview banner (234-09) for a starred.json-imported article whose
 * full content has never been fetched, or whose last fetch attempt failed. It
 * offers "Fetch now" and a link to the page.
 */
export function renderStarredImportBanner(
  container: HTMLElement,
  item: FeedItem,
  onFetchNow: () => void,
): void {
  const banner = container.createDiv({
    cls: "rss-reader-inline-banner rss-reader-starred-import-banner",
  });

  const message = banner.createDiv({
    cls: "rss-reader-starred-import-banner-text",
  });
  const baseText =
    item.starredImportContentState === "failed"
      ? FAILED_BANNER_TEXT
      : UNFETCHED_BANNER_TEXT;
  const importedAtText =
    typeof item.starredImportedAt === "number"
      ? new Date(item.starredImportedAt).toLocaleString()
      : null;
  message.setText(
    importedAtText ? `${baseText} (${importedAtText}).` : `${baseText}.`,
  );

  const actions = banner.createDiv({
    cls: "rss-reader-starred-import-banner-actions",
  });
  actions
    .createEl("button", {
      cls: "rss-reader-starred-import-fetch-now",
      text: "Fetch now",
    })
    .addEventListener("click", () => onFetchNow());

  const openHref = getOpenableHttpHref(item.link);
  if (openHref) {
    const openLink = actions.createEl("a", {
      cls: "rss-reader-starred-import-open-link",
      text: "Open in browser",
      href: openHref,
    });
    openLink.target = "_blank";
    openLink.rel = "noopener noreferrer";
  }
}

export interface FetchStarredImportOptions {
  settings: RssDashboardSettings;
  /** False once the Reader shows something else; the result is then dropped. */
  isCurrent: () => boolean;
  persist: (updates: Partial<FeedItem>) => void;
}

/**
 * Runs the banner's "Fetch now" (234-09). A successful fetch replaces the
 * article's content and clears its content state so the banner won't reappear.
 * A failed one marks the article "failed", so the banner can say so next time.
 * Either change is stored only for a starred or saved article. Returns null
 * when the Reader has moved on.
 */
export async function fetchStarredImport(
  item: FeedItem,
  { settings, isCurrent, persist }: FetchStarredImportOptions,
): Promise<FullArticleFetchResult | null> {
  const proxyUrl =
    settings.corsProxyEnabled && settings.corsProxyUrl
      ? settings.corsProxyUrl
      : undefined;

  const result: FullArticleFetchResult = item.link
    ? await fetchFullArticleContentWithOutcome(
        item.link,
        proxyUrl,
        settings.articleSaving.fetchTimeout,
        { includeArticleReferencesAndCredits: true },
      )
    : { content: "", failureType: "none" };

  if (!isCurrent()) return null;
  const persistKept = (updates: Partial<FeedItem>) => {
    if (item.starred || item.saved) persist(updates);
  };

  if (result.content) {
    if (item.fullContentFetchFailure) clearFetchFailure(item, persist);
    item.content = result.content;
    item.starredImportContentState = undefined;
    // The page's own image (#812), stored with the same gate this path uses
    // for the fetched content: kept in memory for this session, persisted only
    // for a starred or saved article.
    persistFetchedPageImage(
      item,
      result.pageImage,
      settings.feeds,
      persistKept,
    );
    persistKept({
      content: result.content,
      starredImportContentState: undefined,
    });
  } else {
    item.starredImportContentState = "failed";
    persistKept({ starredImportContentState: "failed" });
    new Notice("Could not fetch article content.");
  }
  return result;
}
