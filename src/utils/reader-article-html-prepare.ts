import { normalizeSubstackImageUrlsInDocument } from "./substack-image-url";
import { cleanFetchedArticleDocument } from "./reader-html-cleanup";
import { promoteLazyImageSources } from "./image-url-utils";
import {
  placeHeroImage,
  resolveRelativeUrlsInDocument,
  stripEmbeddedTooltipAttributes,
} from "./reader-article-render";

export interface PrepareArticleHtmlOptions {
  baseUrl: string;
  fallbackHeroUrl?: string;
  title?: string;
  heroSlot?: HTMLElement;
  stripTopHeadline?: boolean;
  feedDescriptionHtml?: string;
  /** Called with the hero image when one is placed in the slot. */
  onHeroImage?: (img: HTMLImageElement) => void;
}

/**
 * Parses `rawHtml`, makes its URLs absolute, strips reader chrome and seeds
 * the hero slot. Returns `rawHtml` unchanged if any step throws.
 */
export function prepareArticleHtml(
  rawHtml: string,
  options: PrepareArticleHtmlOptions,
): string {
  const {
    baseUrl,
    fallbackHeroUrl,
    title,
    heroSlot,
    stripTopHeadline,
    feedDescriptionHtml,
    onHeroImage,
  } = options;
  let html = rawHtml;

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");

    promoteLazyImageSources(doc);

    resolveRelativeUrlsInDocument(doc, baseUrl);

    normalizeSubstackImageUrlsInDocument(doc);

    doc.body
      .querySelectorAll(
        ".image-link-expand, button.restack-image, button.view-image",
      )
      .forEach((el) => el.remove());

    if (stripTopHeadline) {
      // The same cleanup the save path runs (#1362).
      cleanFetchedArticleDocument(doc, {
        feedDescriptionHtml,
        fallbackHeroUrl,
      });
    }

    if (heroSlot) {
      placeHeroImage(doc, heroSlot, fallbackHeroUrl, title, (img) =>
        onHeroImage?.(img),
      );
    }

    stripEmbeddedTooltipAttributes(doc);

    html = doc.body.innerHTML;
  } catch {
    /* intentionally empty */
  }

  return html;
}
