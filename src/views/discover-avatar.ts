import type { DisplaySettings } from "../types/types";
import {
  createSafeIconImage,
  DISCOVER_AVATAR_CLASS,
  failedFeedIconUrls,
} from "../utils/favicon-utils";

const COLOR_COUNT = 7;

function colorIndex(title: string): number {
  let sum = title.length;
  for (const char of title) sum += char.codePointAt(0) ?? 0;
  return sum % COLOR_COUNT;
}

/** The site's icon when the user allows site icons, else the first letter. */
export function renderDiscoverAvatar(
  parent: HTMLElement,
  { title, imageUrl }: { title: string; imageUrl: string },
  display: Pick<DisplaySettings, "useDomainIconsRss">,
): void {
  const avatar = parent.createSpan({
    cls: "rss-dashboard-discover-avatar",
    attr: { "aria-hidden": "true" },
  });
  const showLetter = (): void => {
    avatar.empty();
    avatar.addClass(`is-color-${colorIndex(title)}`);
    avatar.setText(
      (/[\p{L}\p{N}]/u.exec(title)?.[0] ?? title.charAt(0)).toUpperCase(),
    );
  };
  if (
    !display.useDomainIconsRss ||
    !imageUrl ||
    failedFeedIconUrls.has(imageUrl)
  ) {
    showLetter();
    return;
  }
  // Set in the same task as the address, so only visible rows load an icon.
  createSafeIconImage(
    avatar,
    imageUrl,
    "",
    showLetter,
    DISCOVER_AVATAR_CLASS,
  ).loading = "lazy";
}
