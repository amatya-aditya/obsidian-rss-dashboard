import { setIcon } from "obsidian";
import type { FeedItem } from "../types/types";
import type { FullArticleFetchResult } from "./fetch-helpers";
import { getOpenableHttpHref } from "./url-utils";

export const FETCH_FAILURE_FEED_TEXT_TITLE = "This is only the feed's text";
export const FETCH_FAILURE_NO_TEXT_TITLE = "Couldn't load the full article";
export const FETCH_FAILURE_TIMEOUT_TEXT = "The page took too long to load.";
export const FETCH_FAILURE_NETWORK_TEXT = "The full page could not be loaded.";
/** The site answered with a bot challenge instead of the page (#1347). */
export const FETCH_FAILURE_BLOCKED_TEXT =
  "The site refused the request for the full page.";
/** The link is a file or an oversized page, not an article (#1766). */
export const FETCH_FAILURE_UNSUPPORTED_TEXT =
  "The linked file isn't an article, so it wasn't loaded.";
export const FETCH_FAILURE_TRY_AGAIN_TEXT = "Try again";
export const FETCH_FAILURE_OPEN_IN_BROWSER_TEXT = "Open in browser";

/** A remembered failure stops the auto-fetch for this long (#1110). */
export const FETCH_FAILURE_TTL_MS = 24 * 60 * 60 * 1000;

export type FullContentFetchFailure = NonNullable<
  FeedItem["fullContentFetchFailure"]
>;

/** Why a failed fetch failed; the one place `failureReason` maps to it. */
export function fetchFailureReason(
  result: FullArticleFetchResult,
): FullContentFetchFailure["reason"] {
  switch (result.failureReason) {
    case "timeout":
    case "blocked":
    case "unsupported":
      return result.failureReason;
    default:
      return "network";
  }
}

/**
 * The failure to remember for an article (#1110), or undefined when the result
 * is not one worth remembering. Restricted pages have their own banner and
 * `restrictedReason`; a success or an empty-but-clean result is not a failure.
 */
export function buildFetchFailureRecord(
  result: FullArticleFetchResult,
  now: number = Date.now(),
): FullContentFetchFailure | undefined {
  if (result.failureType !== "network") return undefined;
  // A thrown error says nothing about the page, so it is not remembered.
  if (result.failureReason === "unexpected") return undefined;
  // Offline says nothing about the page either; the next open should retry.
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return undefined;
  }
  return {
    reason: fetchFailureReason(result),
    at: now,
  };
}

/**
 * True while the article's remembered failure is recent enough to honor. A
 * link to a file never expires: the page will not turn into an article, and a
 * retry would download it again (#1766).
 */
export function hasActiveFetchFailure(
  item: FeedItem,
  now: number = Date.now(),
): boolean {
  const failure = item.fullContentFetchFailure;
  if (!failure) return false;
  return (
    failure.reason === "unsupported" || now - failure.at < FETCH_FAILURE_TTL_MS
  );
}

type PersistFailurePatch = (patch: Partial<FeedItem>) => void;

/**
 * Applies a finished fetch to the article's failure memory: a network failure
 * is recorded, any other answer clears an earlier record. Returns the record when
 * one was written.
 */
export function applyFetchOutcome(
  item: FeedItem,
  result: FullArticleFetchResult,
  persist: PersistFailurePatch,
): FullContentFetchFailure | undefined {
  const failure = buildFetchFailureRecord(result);
  if (failure) {
    item.fullContentFetchFailure = failure;
    persist({ fullContentFetchFailure: failure });
    return failure;
  }
  // Only a real answer from the page (content or a restricted response)
  // supersedes an old failure; an empty body or a thrown error keeps it.
  const answered =
    result.failureType === "restricted" ||
    (result.failureType === "none" && result.content.trim().length > 0);
  if (item.fullContentFetchFailure && answered) {
    clearFetchFailure(item, persist);
  }
  return undefined;
}

export function clearFetchFailure(
  item: FeedItem,
  persist: PersistFailurePatch,
): void {
  item.fullContentFetchFailure = undefined;
  persist({ fullContentFetchFailure: undefined });
}

export function describeFetchFailure(failure: FullContentFetchFailure): string {
  if (failure.reason === "timeout") return FETCH_FAILURE_TIMEOUT_TEXT;
  if (failure.reason === "blocked") return FETCH_FAILURE_BLOCKED_TEXT;
  if (failure.reason === "unsupported") return FETCH_FAILURE_UNSUPPORTED_TEXT;
  return FETCH_FAILURE_NETWORK_TEXT;
}

/**
 * Card at the end of an article whose full-content fetch failed earlier (#1110,
 * #2360). It says that the text is the feed's, and why.
 * The reader does not fetch such an article on open; "Try again" re-fetches.
 */
export function renderFetchFailureBanner(
  container: HTMLElement,
  item: FeedItem,
  onTryAgain: () => void,
): void {
  const failure = item.fullContentFetchFailure;
  if (!failure || !hasActiveFetchFailure(item)) return;
  // The remembered failure is newer than any stored paywall flag and is the
  // one with an action, so it replaces the paywall banner (#1110).
  container
    .querySelectorAll(".rss-reader-paywall-banner")
    .forEach((paywall) => paywall.remove());
  // One banner per view, however many render paths ask for it.
  if (container.querySelector(".rss-reader-fetch-failure-banner")) return;
  const banner = container.createDiv({
    cls: "rss-reader-inline-banner rss-reader-fetch-failure-banner",
  });
  // A fetch that fails after the article is drawn finds the "Up next" card.
  container.querySelector(".rss-reader-article-navigation")?.before(banner);
  const icon = banner.createSpan({
    cls: "rss-reader-fetch-failure-banner-icon",
    attr: { "aria-hidden": "true" },
  });
  setIcon(icon, "alert-triangle");
  const text = banner.createDiv({
    cls: "rss-reader-fetch-failure-banner-text",
  });
  text.createDiv({
    cls: "rss-reader-fetch-failure-banner-title",
    text:
      item.content || item.description || item.summary
        ? FETCH_FAILURE_FEED_TEXT_TITLE
        : FETCH_FAILURE_NO_TEXT_TITLE,
  });
  text.createDiv({
    cls: "rss-reader-fetch-failure-banner-reason",
    text: describeFetchFailure(failure),
  });
  const actions = banner.createDiv({
    cls: "rss-reader-fetch-failure-banner-actions",
  });
  // A file would be skipped again, so only "Open in browser" is offered.
  if (failure.reason !== "unsupported") {
    const tryAgain = actions.createEl("button", {
      cls: "rss-reader-fetch-failure-try-again",
      text: FETCH_FAILURE_TRY_AGAIN_TEXT,
      attr: { type: "button" },
    });
    tryAgain.addEventListener("click", () => {
      // One retry at a time: the fetch can take the full timeout (#1110).
      tryAgain.disabled = true;
      tryAgain.setText("Trying again…");
      onTryAgain();
    });
  }
  const openHref = getOpenableHttpHref(item.link);
  if (openHref) {
    const openLink = actions.createEl("a", {
      cls: "rss-reader-fetch-failure-open-link",
      text: FETCH_FAILURE_OPEN_IN_BROWSER_TEXT,
      href: openHref,
    });
    openLink.target = "_blank";
    openLink.rel = "noopener noreferrer";
  }
}
