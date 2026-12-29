import { requestUrl } from "obsidian";

/**
 * Black icons on a transparent background disappear on the dark theme (#2374).
 * The icon is downloaded a second time through `requestUrl` to read its pixels:
 * the hosts send no CORS headers, so the displayed `<img>` taints a canvas.
 */

export const NEEDS_TILE_CLASS = "rss-dashboard-icon-needs-tile";

const MIN_TRANSPARENT_SHARE = 0.2;
const MIN_DARK_SHARE = 0.6;
const MAX_SAMPLE_SIZE = 64;
const OPAQUE_ALPHA = 40;
const DARK_LUMINANCE = 70;

const tileChecks = new Map<string, Promise<boolean | null>>();

export function resetIconContrastCache(): void {
  tileChecks.clear();
}

/** True when the pixels are a mostly dark shape on a see-through background. */
export function isDarkSeeThrough(rgba: Uint8ClampedArray): boolean {
  const total = rgba.length / 4;
  let opaque = 0;
  let dark = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if ((rgba[i + 3] ?? 0) < OPAQUE_ALPHA) continue;
    opaque += 1;
    const luminance =
      0.2126 * (rgba[i] ?? 0) +
      0.7152 * (rgba[i + 1] ?? 0) +
      0.0722 * (rgba[i + 2] ?? 0);
    if (luminance < DARK_LUMINANCE) dark += 1;
  }
  return (
    opaque > 0 &&
    (total - opaque) / total > MIN_TRANSPARENT_SHARE &&
    dark / opaque > MIN_DARK_SHARE
  );
}

/** Null when the icon cannot be downloaded or decoded. */
async function downloadAndCheck(
  url: string,
  doc: Document,
): Promise<boolean | null> {
  try {
    const response = await requestUrl({ url });
    const view = doc.defaultView ?? window;
    const bitmap = await view.createImageBitmap(
      new view.Blob([response.arrayBuffer]),
    );
    const scale = Math.min(
      1,
      MAX_SAMPLE_SIZE / Math.max(bitmap.width, bitmap.height),
    );
    const canvas = doc.win.createEl("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return isDarkSeeThrough(
      context.getImageData(0, 0, canvas.width, canvas.height).data,
    );
  } catch {
    return null;
  }
}

function checkIcon(url: string, doc: Document): Promise<boolean | null> {
  let check = tileChecks.get(url);
  if (!check) {
    check = downloadAndCheck(url, doc);
    tileChecks.set(url, check);
  }
  return check;
}

/**
 * Run after a small icon has loaded. Marks a dark see-through icon so dark mode
 * can put a light tile behind it, and on the dark theme replaces a wide
 * wordmark with `squareIconUrl` once that has downloaded. Any failure leaves the
 * icon as it was.
 */
export async function improveIconContrast(
  img: HTMLImageElement,
  src: string,
  squareIconUrl?: string,
): Promise<void> {
  if (!/^https?:\/\//i.test(src)) return;
  const doc = img.ownerDocument;
  const isWide =
    img.naturalHeight > 0 && img.naturalWidth >= 2 * img.naturalHeight;

  if (isWide && squareIconUrl && doc.body.classList.contains("theme-dark")) {
    const needsTile = await checkIcon(squareIconUrl, doc);
    if (needsTile !== null) {
      img.src = squareIconUrl;
      img.classList.toggle(NEEDS_TILE_CLASS, needsTile);
      return;
    }
  }

  if (await checkIcon(src, doc)) img.classList.add(NEEDS_TILE_CLASS);
}
