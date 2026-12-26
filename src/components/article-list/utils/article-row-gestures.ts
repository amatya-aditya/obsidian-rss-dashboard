import type { FeedItem } from "../../../types/types";
import type { ViewDeps } from "../views/view-types";
import { attachLongPress } from "../../../utils/long-press";

/**
 * Opens the article menu on right-click, the menu key and a touch long press.
 * Returns a function that tells if the current touch already opened it.
 */
export function attachArticleMenu(
  rowEl: HTMLElement,
  article: FeedItem,
  deps: Pick<ViewDeps, "showArticleContextMenu">,
): () => boolean {
  const wasOpenedByPress = attachLongPress(rowEl, (event) =>
    deps.showArticleContextMenu(event, article),
  );
  rowEl.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    deps.showArticleContextMenu(event, article);
  });
  return wasOpenedByPress;
}
