import type { FeedItem } from "../types/types";

/**
 * Names the item for the lock screen and the media controls of the system,
 * which otherwise show the title of the window (#2332). Call it when `media`
 * starts. Returns what takes the name away again, unless another item has it.
 */
export function showOnLockScreen(
  media: HTMLMediaElement,
  item: FeedItem,
): () => void {
  const win = media.ownerDocument.defaultView;
  // Not every web view of Obsidian has it.
  const session = win?.navigator.mediaSession;
  if (!win || !session || !("MediaMetadata" in win)) return () => undefined;
  const cover = item.coverImage || item.image || item.itunes?.image?.href || "";
  const metadata = new win.MediaMetadata({
    title: item.title,
    artist: item.feedTitle,
    artwork: /^https?:\/\//i.test(cover) ? [{ src: cover }] : [],
  });
  session.metadata = metadata;
  return () => {
    if (session.metadata === metadata) session.metadata = null;
  };
}
