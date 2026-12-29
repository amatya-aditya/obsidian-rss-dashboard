import { improveIconContrast, resetIconContrastCache } from "./icon-contrast";

export const TRANSPARENT_PIXEL =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";

export const failedFeedIconUrls = new Set<string>();

/**
 * Consecutive failed loads per URL. A URL is blacklisted for the session only
 * after it fails this many times in a row; a successful load clears the count.
 */
const FEED_ICON_FAILURES_BEFORE_BLACKLIST = 2;

const feedIconFailureCounts = new Map<string, number>();

export function resetFeedIconFailureCache(): void {
  failedFeedIconUrls.clear();
  feedIconFailureCounts.clear();
  resetIconContrastCache();
}

function hostName(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

export const DISCOVER_AVATAR_CLASS = "rss-dashboard-discover-avatar-img";

export function createSafeIconImage(
  container: HTMLElement,
  src: string,
  alt: string,
  onErrorFallback: () => void,
  cssClass?: string,
  /** The feed's website, for a square icon in place of a wide wordmark. */
  siteUrl?: string,
): HTMLImageElement {
  const img = container.createEl("img", {
    attr: { src, alt },
    cls: cssClass ?? "rss-dashboard-feed-icon-img",
  });

  img.onload = () => {
    // Once only: swapping in the square icon loads the element again.
    img.onload = null;
    feedIconFailureCounts.delete(src);
    if (cssClass === DISCOVER_AVATAR_CLASS) return;
    // The full host name: extractDomain would cut bbc.co.uk down to co.uk.
    const domain = siteUrl ? hostName(siteUrl) : "";
    void improveIconContrast(
      img,
      src,
      domain ? getFaviconUrl(domain) : undefined,
    );
  };

  img.onerror = () => {
    // Detach both handlers before swapping in the transparent pixel, so its
    // load cannot clear the failure count this handler is about to record.
    img.onload = null;
    img.onerror = null;

    const failures = (feedIconFailureCounts.get(src) ?? 0) + 1;
    if (failures >= FEED_ICON_FAILURES_BEFORE_BLACKLIST) {
      failedFeedIconUrls.add(src);
      feedIconFailureCounts.delete(src);
    } else {
      feedIconFailureCounts.set(src, failures);
    }

    img.src = TRANSPARENT_PIXEL;
    onErrorFallback();
  };

  return img;
}

/** Second-level labels that countries register under, as in co.uk or com.au. */
const SECOND_LEVEL_LABELS = new Set([
  "ac",
  "co",
  "com",
  "edu",
  "gov",
  "net",
  "ne",
  "or",
  "org",
]);

/** The site part of a host name: its last two labels, or three under co.uk. */
function siteDomain(hostname: string): string {
  // An IPv4 address has no site part to cut down to.
  if (/^[\d.]+$/.test(hostname)) return hostname;
  const parts = hostname.split(".");
  const [second = "", top = ""] = parts.slice(-2);
  const twoPartEnding = top.length === 2 && SECOND_LEVEL_LABELS.has(second);
  return parts.slice(twoPartEnding ? -3 : -2).join(".");
}

export function extractDomain(url: string): string {
  try {
    return siteDomain(new URL(url).hostname);
  } catch {
    const hostname = url.match(/https?:\/\/([^/?]+)/)?.[1];
    return hostname ? siteDomain(hostname) : "";
  }
}

export function getFaviconUrl(domain: string): string {
  if (!domain) return "";
  return `https://www.google.com/s2/favicons?sz=32&domain_url=http://${domain}`;
}
