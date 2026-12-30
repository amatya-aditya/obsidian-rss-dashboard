/**
 * Feed view's image area is as high as its image needs, which is only known
 * once the image has loaded. Until then the area keeps a reserved height, and
 * sizes already seen are remembered so that a redraw reserves the right one.
 */

interface ImageSize {
  width: number;
  height: number;
}

const PENDING_CLASS = "rss-dashboard-feed-image-pending";
const MAX_REMEMBERED_SIZES = 1000;

const rememberedSizes = new Map<string, ImageSize>();

function rememberSize(imageUrl: string, size: ImageSize): void {
  rememberedSizes.delete(imageUrl);
  rememberedSizes.set(imageUrl, size);
  if (rememberedSizes.size > MAX_REMEMBERED_SIZES) {
    const oldest = rememberedSizes.keys().next();
    if (!oldest.done) rememberedSizes.delete(oldest.value);
  }
}

/** Resizing an area that starts above the visible list moves the text being read. */
function startsAboveVisibleList(region: HTMLElement): boolean {
  const list = region.closest(".rss-dashboard-articles");
  if (!list) return false;
  return region.getBoundingClientRect().top < list.getBoundingClientRect().top;
}

export function reserveFeedImageHeight(
  region: HTMLElement,
  image: HTMLImageElement,
  imageUrl: string,
): void {
  const known = rememberedSizes.get(imageUrl);
  if (known) {
    region.setCssProps({
      "--rss-dashboard-feed-image-ratio": `${known.width} / ${known.height}`,
      "--rss-dashboard-feed-image-height": `${known.height}px`,
    });
  }
  region.addClass(PENDING_CLASS);

  image.addEventListener("load", () => {
    const { naturalWidth: width, naturalHeight: height } = image;
    if (width > 0 && height > 0) rememberSize(imageUrl, { width, height });
    // A known size was reserved exactly, so releasing it moves nothing.
    if (!known && startsAboveVisibleList(region)) return;
    region.removeClass(PENDING_CLASS);
  });
}
