import { setTooltip } from "obsidian";
import { isLightboxEligibleImage } from "./full-size-image-resolver";
import {
  buildReaderImageTooltipText,
  getReaderImageFilename,
} from "./reader-article-render";
import { applyReaderImageLoading } from "./reader-image-loading";
import { recoverFailedSubstackImageElement } from "./substack-image-url";

export interface ReaderImageOptions {
  /** The article's title, for an image that names itself no better. */
  title: string | undefined;
  /** Holds the hidden texts that name the images for assistive technology. */
  labelHost: HTMLElement;
  openImage: (img: HTMLImageElement) => void;
}

/** Shared by every Reader, so two open articles never use the same id. */
let accessibleTextIndex = 0;

/**
 * Applies the Reader's image affordances — responsive class, lazy loading,
 * tooltip and image viewer — and keeps the Substack error recovery attached. The
 * recovery path replaces a failed `<img>` with a clone, which does not inherit
 * event listeners, so a replacement is reset and decorated again rather than
 * losing its click and keyboard handlers.
 */
export function decorateReaderImage(
  img: HTMLImageElement,
  options: ReaderImageOptions,
  recovered = false,
): void {
  if (recovered) {
    // cloneNode copies these classes but none of the loading state behind
    // them, so clear them for a fresh pass.
    img.removeClass("rss-reader-responsive-img");
    img.removeClass("rss-reader-lazy-img");
    img.removeClass("rss-reader-zoomable-img");
    img.removeClass("is-loading");
    img.removeClass("is-revealed");
  }
  img.addClass("rss-reader-responsive-img");
  // Before the error listener below, so a failed image is revealed before
  // Substack recovery clones it.
  applyReaderImageLoading(img);
  makeReaderImageInteractive(img, options);
  img.addEventListener("error", () => {
    const replacement = recoverFailedSubstackImageElement(img);
    if (replacement) decorateReaderImage(replacement, options, true);
  });
}

/** Adds the tooltip, the accessible name and the image viewer to an image. */
export function makeReaderImageInteractive(
  img: HTMLImageElement,
  options: ReaderImageOptions,
): void {
  addImageTooltip(img, options);
  addImageViewer(img, options.openImage);
}

function addImageViewer(
  img: HTMLImageElement,
  openImage: (img: HTMLImageElement) => void,
): void {
  if (!isLightboxEligibleImage(img)) return;

  img.addClass("rss-reader-zoomable-img");
  img.setAttribute("role", "button");
  img.setAttribute("tabindex", "0");
  img.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    img.click();
  });
  img.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    openImage(img);
  });
}

function addImageTooltip(
  img: HTMLImageElement,
  { title, labelHost }: ReaderImageOptions,
): void {
  const filename = getReaderImageFilename(img);
  const altText = img.getAttribute("alt");
  const tooltipText = buildReaderImageTooltipText(altText, title, filename);
  const opensLightbox = isLightboxEligibleImage(img);

  if (tooltipText) {
    setTooltip(img, tooltipText);
    // A recovered replacement lands inside the tooltip host already built for
    // the image it replaced, so only wrap the picture the first time.
    if (opensLightbox && !img.closest(".rss-reader-image-tooltip-host")) {
      const tooltipTarget = img.closest("picture") ?? img;
      const parent = tooltipTarget.parentElement;
      if (parent) {
        const tooltipHost = parent.createSpan({
          cls: "rss-reader-image-tooltip-host",
        });
        parent.insertBefore(tooltipHost, tooltipTarget);
        tooltipHost.appendChild(tooltipTarget);
        tooltipHost.createSpan({
          cls: "rss-reader-image-focus-tooltip",
          text: tooltipText,
          attr: { "aria-hidden": "true" },
        });
      }
    }
  }

  const makeAccessibleText = (text: string): string => {
    const id = `rss-reader-image-text-${++accessibleTextIndex}`;
    labelHost.createSpan({ attr: { id, hidden: "" } }).setText(text);
    return id;
  };

  if (altText === "" && !opensLightbox) {
    img.setAttribute("aria-hidden", "true");
  } else if (altText === "" && opensLightbox) {
    img.setAttribute(
      "aria-labelledby",
      makeAccessibleText("Open image in lightbox"),
    );
  } else if (altText?.trim()) {
    img.setAttribute("aria-labelledby", makeAccessibleText(altText));
    if (
      filename &&
      filename.toLocaleLowerCase() !== altText.trim().toLocaleLowerCase()
    ) {
      img.setAttribute("aria-describedby", makeAccessibleText(filename));
    }
  } else if (filename) {
    img.setAttribute("aria-labelledby", makeAccessibleText(filename));
  } else if (opensLightbox) {
    img.setAttribute("aria-label", "Open image in lightbox");
  }
}
