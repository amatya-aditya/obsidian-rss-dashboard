import { hostMatches } from "./url-host";

// Image sources in feed HTML are often protocol-relative ("//host/path").
function imageHostMatches(url: string, domain: string): boolean {
  return hostMatches(url.startsWith("//") ? `https:${url}` : url, domain);
}

export function optimizeImageUrl(url: string, maxWidth = 600): string {
  if (!url) return url;

  // NPR / Brightspot CDN
  if (
    imageHostMatches(url, "brightspotcdn.com") ||
    imageHostMatches(url, "media.npr.org")
  ) {
    return url
      .replace(/\/resize\/\d+x\d+!?\//g, `/resize/${maxWidth}x/`)
      .replace(/\/(?:crop\/)?\d+x\d+(?:[+]\d+[+]\d*)?\//g, "/");
  }

  // WordPress Photon / Jetpack CDN
  if (
    imageHostMatches(url, "i0.wp.com") ||
    imageHostMatches(url, "i1.wp.com") ||
    imageHostMatches(url, "i2.wp.com")
  ) {
    try {
      const parsed = new URL(url);
      parsed.searchParams.set("w", String(maxWidth));
      parsed.searchParams.delete("h");
      return parsed.toString();
    } catch {
      return url;
    }
  }

  // Cloudinary
  if (imageHostMatches(url, "cloudinary.com")) {
    return url.replace(/\/upload\//, `/upload/w_${maxWidth},c_scale/`);
  }

  // Generic: return unchanged (unknown CDN, no safe transform)
  return url;
}

const LATEX_PATH = "latex.php?";
const LATEX_PARAM = "latex=";

function asciiLower(code: number): number {
  return code >= 65 && code <= 90 ? code + 32 : code;
}

function isWordCode(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  );
}

/** Index of `needle` (lowercase ASCII) in `text[from, limit)`, ignoring ASCII case, or -1. */
function indexOfAsciiInsensitive(
  text: string,
  needle: string,
  from: number,
  limit = text.length,
): number {
  const last = limit - needle.length;
  for (let i = from; i <= last; i++) {
    let j = 0;
    while (
      j < needle.length &&
      asciiLower(text.charCodeAt(i + j)) === needle.charCodeAt(j)
    ) {
      j++;
    }
    if (j === needle.length) return i;
  }
  return -1;
}

/** True when a `latex=` parameter (not part of a longer word) sits in `text[from, end)`. */
function hasLatexParam(text: string, from: number, end: number): boolean {
  let at = indexOfAsciiInsensitive(text, LATEX_PARAM, from, end);
  while (at >= 0) {
    if (!isWordCode(text.charCodeAt(at - 1))) return true;
    at = indexOfAsciiInsensitive(text, LATEX_PARAM, at + 1, end);
  }
  return false;
}

/**
 * Text-only check for a `latex.php?...latex=` URL, used when the source will
 * not parse as a URL. `latex.php?` must start the text or follow a `/`, and no
 * `#` may sit between it and the `latex=` parameter. Each query span is
 * scanned once, so the cost grows linearly with the input length.
 */
export function hasLatexPhpQuery(text: string): boolean {
  let scannedTo = 0;
  let at = indexOfAsciiInsensitive(text, LATEX_PATH, 0);
  while (at >= 0) {
    const from = at + LATEX_PATH.length;
    // A span inside one already scanned cannot hold a match the first missed.
    if (from >= scannedTo && (at === 0 || text.charCodeAt(at - 1) === 47)) {
      const hash = text.indexOf("#", from);
      const end = hash < 0 ? text.length : hash;
      if (hasLatexParam(text, from, end)) return true;
      scannedTo = end;
    }
    at = indexOfAsciiInsensitive(text, LATEX_PATH, at + 1);
  }
  return false;
}

/** Returns whether an image is a WordPress-rendered LaTeX formula. */
export function isLatexFormulaImage(
  src: string | null | undefined,
  className?: string | null,
): boolean {
  const hasLatexClass = (className ?? "")
    .split(/\s+/)
    .some((token) => token.toLowerCase() === "latex");
  if (hasLatexClass) return true;

  const trimmedSrc = src?.trim();
  if (!trimmedSrc) return false;

  try {
    const parsed = new URL(trimmedSrc, "https://rss-dashboard.invalid");
    return (
      parsed.pathname.toLowerCase().endsWith("/latex.php") &&
      parsed.searchParams.has("latex")
    );
  } catch {
    return hasLatexPhpQuery(trimmedSrc);
  }
}

/** DOM convenience wrapper for {@link isLatexFormulaImage}. */
export function isLatexFormulaImageElement(image: Element): boolean {
  return isLatexFormulaImage(
    image.getAttribute("src"),
    image.getAttribute("class"),
  );
}

/** URL fragments a feed uses for a tracking pixel, beacon or spacer image. */
const TRACKING_PIXEL_URL_PATTERNS = [
  "tracking/",
  "pixel.gif",
  "beacon.",
  "1x1",
  "/track/",
  "rss-pixel",
];

/**
 * Returns whether a URL ends in the word a script printed for a missing value,
 * as in `<img src='undefined'>` in a feed. Once made absolute against the feed
 * address it asks the server for a file that is not there.
 */
export function isMissingValueUrl(url: string): boolean {
  return /(?:^|\/)(?:undefined|null)$/.test(url.trim());
}

/**
 * A declared `width` or `height` below 2 pixels marks a hidden counter or
 * spacer, so 0, 1 and fractional sizes are hidden. A value with no leading
 * number (`auto`) declares no pixel size, while a percentage reads as its
 * leading number.
 */
function isHiddenImageSize(value: string | null | undefined): boolean {
  const size = parseInt(value?.trim() ?? "", 10);
  return !Number.isNaN(size) && size <= 1;
}

/**
 * Returns whether an image is an unusable tracking pixel, beacon or spacer: its
 * URL holds a known fragment, or the tag declares a width or height of 0 or 1.
 * A URL for a missing value is unusable too.
 * A counter such as `count.gif` names no known fragment, so its declared size
 * is what rejects it (#1169).
 */
export function isTrackingPixel(
  url: string,
  width?: string | null,
  height?: string | null,
): boolean {
  return (
    isMissingValueUrl(url) ||
    TRACKING_PIXEL_URL_PATTERNS.some((pattern) => url.includes(pattern)) ||
    isHiddenImageSize(width) ||
    isHiddenImageSize(height)
  );
}

/** DOM convenience wrapper for {@link isTrackingPixel}. */
export function isTrackingPixelElement(image: Element): boolean {
  return isTrackingPixel(
    image.getAttribute("src") ?? "",
    image.getAttribute("width"),
    image.getAttribute("height"),
  );
}

/**
 * Hosts that serve user avatars rather than an article's own picture. A page's
 * declared image can point at the author's profile picture — the #812 evidence
 * is a GitHub Blog byline at `avatars.githubusercontent.com/u/78101617` — and
 * showing that as the article's hero is worse than showing none.
 */
const AVATAR_IMAGE_HOSTS = ["avatars.githubusercontent.com", "gravatar.com"];

/**
 * Returns whether an image is served by a known avatar host (#1342). A host
 * allow/deny list, not a URL-shape heuristic, so an ordinary CDN path that
 * merely mentions one of these hosts is not caught. A non-URL and a relative
 * path return false; a protocol-relative `//host/path` is matched on its host.
 */
export function isAvatarImageUrl(url: string): boolean {
  return AVATAR_IMAGE_HOSTS.some((host) => imageHostMatches(url, host));
}

/**
 * One attribute of an HTML tag: its lowercase name and its value, quoted or
 * bare. A global pattern is safe to reuse with `matchAll`, which clones it.
 */
const TAG_ATTRIBUTE_PATTERN =
  /(?:^|\s)([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;

/**
 * The attributes of one HTML tag, keyed by lowercase name. Reading name/value
 * pairs, rather than probing the raw text for `width=`, keeps a size mentioned
 * inside another attribute's value (`alt="shown width=1 wide"`) or in a
 * `data-` attribute from reading as a declared size.
 */
function readTagAttributes(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();

  for (const match of tag.matchAll(TAG_ATTRIBUTE_PATTERN)) {
    const name = match[1]?.toLowerCase();
    if (name) attributes.set(name, match[2] ?? match[3] ?? match[4] ?? "");
  }

  return attributes;
}

/**
 * Text convenience wrapper for {@link isTrackingPixel}: reads one `<img>` tag's
 * `src` and its declared `width`/`height`, for the callers that scan feed HTML
 * with a regex instead of the DOM.
 */
export function isTrackingPixelTag(tag: string): boolean {
  const attributes = readTagAttributes(tag);
  return isTrackingPixel(
    attributes.get("src") ?? "",
    attributes.get("width"),
    attributes.get("height"),
  );
}

/**
 * Returns the first non-empty URL that is neither a rendered formula image nor
 * a tracking pixel, beacon or spacer (#1182). The size-aware check cannot apply
 * here: a bare stored URL carries no declared `width`/`height`.
 */
export function firstNonFormulaImageUrl(
  candidates: readonly (string | null | undefined)[],
): string | undefined {
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed && !isLatexFormulaImage(trimmed) && !isTrackingPixel(trimmed)) {
      return trimmed;
    }
  }
  return undefined;
}

/**
 * Returns the first image element that is eligible for an article-media role:
 * neither a rendered formula nor a tracking pixel, beacon or spacer. The size
 * check is what rejects a counter such as `count.gif` (#1170), whose URL names
 * no known fragment.
 */
export function findFirstNonFormulaImage(
  root: ParentNode,
): HTMLImageElement | null {
  return (
    Array.from(root.querySelectorAll<HTMLImageElement>("img")).find(
      (image) =>
        !isLatexFormulaImageElement(image) && !isTrackingPixelElement(image),
    ) ?? null
  );
}

/** Returns whether an element is or contains a rendered formula image. */
export function containsLatexFormulaImage(root: Element): boolean {
  if (
    root.tagName.toLowerCase() === "img" &&
    isLatexFormulaImageElement(root)
  ) {
    return true;
  }

  return Array.from(root.querySelectorAll("img")).some((image) =>
    isLatexFormulaImageElement(image),
  );
}

export function optimizeImageUrlsInContent(
  content: string,
  maxWidth = 600,
): string {
  if (!content) return content;

  return content.replace(
    /<img([^>]+)src=["']([^"']+)["']/gi,
    (match: string, attributes: string, src: string) => {
      const optimizedSrc = optimizeImageUrl(src, maxWidth);
      return `<img${attributes}src="${optimizedSrc}"`;
    },
  );
}

export function sanitizeImageUrl(raw: unknown): string {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "undefined" || trimmed === "null") return "";
  if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://"))
    return "";
  return trimmed;
}

/** Attributes lazy-loading plugins keep the real image URL in, best first. */
const LAZY_SRC_ATTRIBUTES = [
  "data-src",
  "data-lazy-src",
  "data-lazy",
  "data-original",
] as const;

/** A `src` that stands in for the picture: absent, blank, or an inline `data:` placeholder. */
function isPlaceholderSrc(src: string | null): boolean {
  const trimmed = src?.trim() ?? "";
  return !trimmed || trimmed === "about:blank" || trimmed.startsWith("data:");
}

/** An absolute http(s) URL, the only candidate allowed to become a `src`. */
function isHttpUrl(value: string): boolean {
  return sanitizeImageUrl(value) !== "";
}

interface SrcsetCandidate {
  url: string;
  score: number;
}

/** A width/density descriptor as a comparable score; no descriptor is the baseline. */
function scoreSrcsetDescriptor(descriptor: string): number {
  const token = descriptor.trim().split(/\s+/)[0] ?? "";
  if (token.endsWith("w")) {
    const width = Number.parseInt(token.slice(0, -1), 10);
    if (!Number.isNaN(width)) return width;
  }
  if (token.endsWith("x")) {
    const density = Number.parseFloat(token.slice(0, -1));
    if (!Number.isNaN(density)) return density * 1000;
  }
  return 1;
}

/**
 * Reads a `srcset` list into candidates. A URL runs to the next whitespace, so
 * a URL that itself contains commas stays whole; the separator can follow a
 * descriptor with or without a space (`a.jpg 640w, b.jpg 1400w` and
 * `a.jpg 640w,b.jpg 1400w` both split) (#1361).
 */
function parseSrcsetCandidates(srcset: string): SrcsetCandidate[] {
  const candidates: SrcsetCandidate[] = [];
  let index = 0;

  while (index < srcset.length) {
    while (index < srcset.length && /[\s,]/.test(srcset.charAt(index)))
      index += 1;
    if (index >= srcset.length) break;

    const urlStart = index;
    while (index < srcset.length && !/\s/.test(srcset.charAt(index)))
      index += 1;
    let url = srcset.slice(urlStart, index);
    let descriptor = "";

    if (url.endsWith(",")) {
      url = url.replace(/,+$/, "");
    } else {
      const descriptorStart = index;
      while (index < srcset.length && srcset.charAt(index) !== ",") index += 1;
      descriptor = srcset.slice(descriptorStart, index);
    }

    if (url) {
      candidates.push({ url, score: scoreSrcsetDescriptor(descriptor) });
    }

    while (index < srcset.length && srcset.charAt(index) === ",") index += 1;
  }

  return candidates;
}

/**
 * Picks the highest-resolution candidate from a `srcset` list, optionally
 * ignoring candidates `accept` refuses before ranking them (#1361).
 */
export function extractHighestResolutionFromSrcset(
  srcset: string | null | undefined,
  accept: (url: string) => boolean = () => true,
): string | null {
  let bestUrl: string | null = null;
  let bestScore = -1;

  for (const candidate of parseSrcsetCandidates((srcset || "").trim())) {
    if (!accept(candidate.url) || candidate.score <= bestScore) continue;
    bestScore = candidate.score;
    bestUrl = candidate.url;
  }

  return bestUrl;
}

/**
 * Removes the "view image in full size" control label a server-rendered
 * picture sits behind. The label drives a client-side zoom that a fetch never
 * runs, so it is noise once the image is kept (#1361).
 */
function removePictureControlLabel(picture: Element): void {
  const control = picture.closest('[role="button"]');
  if (!control) return;
  for (const child of Array.from(control.children)) {
    if (child.tagName === "SPAN" && !child.querySelector("img, picture")) {
      child.remove();
    }
  }
}

/**
 * Gives a `<picture>` whose `<img>` has no usable `src` the best candidate from
 * its sources' `srcset` lists, or from the image's own `srcset`. Server-rendered
 * pages (Medium, for one) leave the `src` to a client script that a fetch never
 * runs, and Readability drops the whole `<picture>` when the `img` has no `src`
 * (#1361). A real `src`, and any non-http(s) candidate, is left alone.
 */
export function promotePictureImageSources(root: ParentNode): void {
  root.querySelectorAll("img").forEach((img) => {
    const picture = img.closest("picture");
    if (!picture || !isPlaceholderSrc(img.getAttribute("src"))) return;

    const sourceCandidate = Array.from(
      picture.querySelectorAll<HTMLSourceElement>("source[srcset]"),
    )
      .map((source) =>
        extractHighestResolutionFromSrcset(
          source.getAttribute("srcset"),
          isHttpUrl,
        ),
      )
      .find((url): url is string => !!url);
    const imageCandidate = extractHighestResolutionFromSrcset(
      img.getAttribute("srcset"),
      isHttpUrl,
    );
    const candidate = sourceCandidate ?? imageCandidate;

    if (!candidate) return;
    img.setAttribute("src", candidate);
    removePictureControlLabel(picture);
  });
}

/** A single URL or path, not a flag such as `true` or `lazy` or a list. */
function isLazyUrlValue(value: string): boolean {
  return (
    value !== "" &&
    !/\s/.test(value) &&
    !isPlaceholderSrc(value) &&
    /[/.]/.test(value)
  );
}

/**
 * Gives an `<img>` that a lazy-loading plugin left without a real `src` its
 * URL from `data-src`, `data-lazy-src`, `data-lazy` or `data-original`, and
 * its `srcset` from `data-srcset`. Browsers ignore those attributes, so the
 * image shows blank until a script swaps them in, and the Reader runs none.
 * A usable `src` is left alone.
 */
export function promoteLazyImageSources(root: ParentNode): void {
  root.querySelectorAll("img").forEach((img) => {
    if (!isPlaceholderSrc(img.getAttribute("src"))) return;

    for (const name of LAZY_SRC_ATTRIBUTES) {
      const value = img.getAttribute(name)?.trim() ?? "";
      if (!isLazyUrlValue(value)) continue;
      img.setAttribute("src", value);
      break;
    }

    const srcset = img.getAttribute("data-srcset")?.trim() ?? "";
    if (srcset && !img.getAttribute("srcset")) {
      img.setAttribute("srcset", srcset);
    }
  });
}
