import { isMissingValueUrl } from "./image-url-utils";
import {
  normalizeSubstackImageSrcset,
  normalizeSubstackImageUrl,
} from "./substack-image-url";
import {
  YOUTUBE_VIDEO_ID_ATTRIBUTE,
  parseYouTubeEmbedId,
  youTubeWatchUrl,
} from "./youtube-embed";

const BLOCKED_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "link",
  "meta",
  "base",
]);

// Rich mode never rendered these as their own element kind (createEl makes an
// HTML element), so unwrapping them would only surface fallback copies and
// icon titles that stayed hidden or empty before.
const RICH_BLOCKED_TAGS = new Set(["noscript", "svg"]);

const RICH_ALLOWED_TAGS = new Set([
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "div",
  "span",
  "br",
  "hr",
  "wbr",
  "a",
  "img",
  "picture",
  "source",
  "figure",
  "figcaption",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "blockquote",
  "pre",
  "code",
  "kbd",
  "samp",
  "var",
  "em",
  "strong",
  "b",
  "i",
  "u",
  "s",
  "del",
  "ins",
  "mark",
  "small",
  "sub",
  "sup",
  "abbr",
  "cite",
  "q",
  "dfn",
  "time",
  "bdi",
  "bdo",
  "ruby",
  "rt",
  "rp",
  "details",
  "summary",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "caption",
  "colgroup",
  "col",
  "video",
  "audio",
  "track",
  "article",
  "section",
  "header",
  "footer",
  "nav",
  "aside",
  "main",
  "address",
  "hgroup",
]);

const STRICT_ALLOWED_TAGS = new Set([
  "p",
  "br",
  "ul",
  "ol",
  "li",
  "strong",
  "em",
  "code",
  "pre",
  "blockquote",
  "a",
]);

/**
 * Attributes that take a URL the browser may navigate to or fetch, other than
 * `href`, `src`, `poster`, and `srcset`, which have their own handling below.
 * Rich mode copies unknown attributes through as-is, so each of these must
 * pass the same check as `href` or it would carry e.g. a `javascript:` URL.
 */
const URL_ATTRIBUTES = new Set([
  "action",
  "formaction",
  "cite",
  "background",
  "longdesc",
  "lowsrc",
  "dynsrc",
  "data",
  "codebase",
  "classid",
  "archive",
  "manifest",
  "icon",
  "profile",
  "xlink:href",
  "xml:base",
]);

/**
 * Attributes that only report a click or a load to another address. Feed
 * content never needs them, so they are dropped whatever their value.
 */
const REPORTING_ATTRIBUTES = ["ping", "attributionsrc"];

/** Removes the reporting attributes from HTML that is kept as HTML. */
export function removeReportingAttributes(root: ParentNode): void {
  for (const name of REPORTING_ATTRIBUTES) {
    root.querySelectorAll(`[${name}]`).forEach((el) => {
      el.removeAttribute(name);
    });
  }
}

export interface SafeHtmlOptions {
  mode?: "strict" | "rich";
}

function isSafeHref(href: string): boolean {
  const trimmed = (href || "").trim();
  if (!trimmed) return false;

  const lower = trimmed.toLowerCase();
  if (lower.startsWith("javascript:")) return false;

  if (lower.startsWith("http://")) return true;
  if (lower.startsWith("https://")) return true;
  if (lower.startsWith("mailto:")) return true;

  return false;
}

function isSafeFragmentHref(href: string): boolean {
  return (href || "").trim().startsWith("#");
}

function isSafeSrc(src: string): boolean {
  const trimmed = (src || "").trim();
  if (!trimmed) return false;

  const lower = trimmed.toLowerCase();
  if (lower.startsWith("javascript:")) return false;
  if (lower.startsWith("vbscript:")) return false;

  if (lower.startsWith("http://")) return true;
  if (lower.startsWith("https://")) return true;
  if (lower.startsWith("data:image/")) return true;

  return false;
}

function sanitizeSrcset(srcset: string): string {
  const entries = srcset
    .split(/,\s+(?=(?:https?:\/\/|data:image\/))/i)
    .map((entry) => entry.trim())
    .filter(Boolean);
  const safeEntries: string[] = [];

  for (const entry of entries) {
    const firstSpace = entry.search(/\s/);
    const url = firstSpace === -1 ? entry : entry.slice(0, firstSpace);
    const descriptor = firstSpace === -1 ? "" : entry.slice(firstSpace).trim();

    // Browser srcset parsing treats commas as candidate separators, so
    // comma-bearing URL tokens like Substack CDN fetch URLs are not reliable
    // inside srcset even when they are valid plain src URLs.
    if (url.includes(",")) {
      continue;
    }

    if (!isSafeSrc(url)) {
      continue;
    }

    safeEntries.push(descriptor ? `${url} ${descriptor}` : url);
  }

  return safeEntries.join(", ");
}

/**
 * Validates if an attribute name is a valid HTML attribute name.
 * Rejects names containing quotes, whitespace, control characters, or other invalid characters.
 * @param name - The attribute name to validate
 * @returns true if the name is valid for use with setAttribute, false otherwise
 */
function isValidAttributeName(name: string): boolean {
  if (!name || name.length === 0) return false;

  // HTML attribute names must not contain:
  // - Spaces, tabs, line feeds, form feeds, carriage returns
  // - Null characters
  // - Quotes (single or double)
  // - Forward slash (/)
  // - Greater-than (>) sign
  // - Equals (=) sign
  const invalidChars = /[\s"'/>=]/;

  const hasControlChars = Array.from(name).some((char) => {
    const code = char.charCodeAt(0);
    return code <= 0x1f || code === 0x7f;
  });

  return !invalidChars.test(name) && !hasControlChars;
}

function copySafeAttributes(fromEl: HTMLElement, toEl: HTMLElement): void {
  Array.from(fromEl.attributes).forEach((attr) => {
    const name = attr.name.toLowerCase();
    const value = attr.value || "";

    if (name.startsWith("on")) {
      return;
    }

    if (name === "style") {
      return;
    }

    if (REPORTING_ATTRIBUTES.includes(name)) {
      return;
    }

    // The YouTube marker is the sanitizer's own contract with the reader's
    // post-render step; a feed must not be able to forge it.
    if (name === YOUTUBE_VIDEO_ID_ATTRIBUTE) {
      return;
    }

    if (name === "href") {
      const normalizedHref = normalizeSubstackImageUrl(value);
      if (isSafeHref(normalizedHref) || isSafeFragmentHref(normalizedHref)) {
        toEl.setAttribute("href", normalizedHref.trim());
      }
      return;
    }

    if (name === "src" || name === "poster") {
      const normalizedSrc = normalizeSubstackImageUrl(value);
      if (isSafeSrc(normalizedSrc)) {
        toEl.setAttribute(name, normalizedSrc.trim());
      }
      return;
    }

    if (URL_ATTRIBUTES.has(name)) {
      if (isSafeHref(value)) {
        toEl.setAttribute(name, value.trim());
      }
      return;
    }

    if (name === "srcset") {
      const safeSrcset = sanitizeSrcset(normalizeSubstackImageSrcset(value));
      if (safeSrcset) {
        toEl.setAttribute("srcset", safeSrcset);
      }
      return;
    }

    // For generic attributes, validate the name and wrap in try-catch
    // to handle malformed attribute names that would throw InvalidCharacterError
    if (isValidAttributeName(attr.name)) {
      try {
        toEl.setAttribute(attr.name, attr.value);
      } catch {
        // Silently drop attributes that cannot be set (e.g., from malformed HTML)
        // This prevents one bad attribute from truncating the entire DOM subtree
      }
    }
    // If name is invalid, silently skip it instead of throwing
  });

  const href = toEl.getAttribute("href");
  if (toEl.tagName.toLowerCase() === "a" && href) {
    if (href.startsWith("#")) return;
    toEl.setAttribute("target", "_blank");
    toEl.setAttribute("rel", "noopener noreferrer");
  }
}

function copyStrictAttributes(fromEl: HTMLElement, toEl: HTMLElement): void {
  if (toEl.tagName.toLowerCase() !== "a") {
    return;
  }

  const href = fromEl.getAttribute("href") || "";
  if (!isSafeHref(href) && !isSafeFragmentHref(href)) {
    return;
  }

  toEl.setAttribute("href", href.trim());
  if (isSafeFragmentHref(href)) return;
  toEl.setAttribute("target", "_blank");
  toEl.setAttribute("rel", "noopener noreferrer");
}

/**
 * Rich mode drops iframes, which leaves an empty box where a feed embedded a
 * YouTube player. Replace a recognized embed with a marked link built from the
 * validated video ID; the original `src` is never copied through. The marker
 * lets the reader's post-render step upgrade the link into a playable video.
 */
function appendYouTubeEmbedLink(
  ownerDoc: Document,
  parent: HTMLElement,
  iframe: HTMLElement,
): void {
  const videoId = parseYouTubeEmbedId(iframe.getAttribute("src") || "");
  if (!videoId) return;

  const link = ownerDoc.win.createEl("a", { cls: "rss-youtube-embed-watch" });
  link.setAttribute("href", youTubeWatchUrl(videoId));
  link.setAttribute("target", "_blank");
  link.setAttribute("rel", "noopener noreferrer");
  link.setAttribute(YOUTUBE_VIDEO_ID_ATTRIBUTE, videoId);
  link.textContent = "Watch on YouTube";
  parent.appendChild(link);
}

function sanitizeAndAppendNode(
  ownerDoc: Document,
  parent: HTMLElement,
  node: Node,
  mode: "strict" | "rich",
): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent || "";
    if (text) parent.appendChild(ownerDoc.createTextNode(text));
    return;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  // Stored articles can hold one, so dropping it here covers them too.
  if (tag === "img" && isMissingValueUrl(el.getAttribute("src") ?? "")) return;

  if (tag === "iframe" && mode === "rich") {
    appendYouTubeEmbedLink(ownerDoc, parent, el);
    return;
  }

  if (
    BLOCKED_TAGS.has(tag) ||
    (mode === "rich" && RICH_BLOCKED_TAGS.has(tag))
  ) {
    return;
  }

  const allowed = mode === "rich" ? RICH_ALLOWED_TAGS : STRICT_ALLOWED_TAGS;
  if (!allowed.has(tag)) {
    Array.from(el.childNodes).forEach((child) =>
      sanitizeAndAppendNode(ownerDoc, parent, child, mode),
    );
    return;
  }

  const next = ownerDoc.win.createEl(tag);
  if (mode === "rich") {
    copySafeAttributes(el, next);
  } else {
    copyStrictAttributes(el, next);
  }

  Array.from(el.childNodes).forEach((child) =>
    sanitizeAndAppendNode(ownerDoc, next, child, mode),
  );

  parent.appendChild(next);
}

function escapeMathContainerMarkup(html: string): string {
  return html.replace(
    /(<span\b[^>]*\bclass=(['"])[^'"]*\bmath-container\b[^'"]*\2[^>]*>)([\s\S]*?)(<\/span\s*>)/gi,
    (
      _match,
      openingTag: string,
      _quote: string,
      math: string,
      closingTag: string,
    ) =>
      `${openingTag}${math.replace(/</g, "&lt;").replace(/>/g, "&gt;")}${closingTag}`,
  );
}

export function sanitizeAndAppendHtml(
  container: HTMLElement,
  rawHtml: string,
  options: SafeHtmlOptions = {},
): void {
  const html = (rawHtml || "").trim();
  if (!html) return;
  const mode = options.mode ?? "strict";

  const parser = new DOMParser();
  const doc = parser.parseFromString(
    escapeMathContainerMarkup(html),
    "text/html",
  );
  const ownerDoc = container.ownerDocument || activeDocument;

  Array.from(doc.body.childNodes).forEach((node) =>
    sanitizeAndAppendNode(ownerDoc, container, node, mode),
  );
}
