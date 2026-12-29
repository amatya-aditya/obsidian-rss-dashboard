/** Space kept between the text and the edge of its scroll area. */
const MARGIN_PX = 24;

/** The part of `area` that no on-screen keyboard covers. */
function visibleBottom(area: DOMRect, win: Window | null): number {
  const viewport = win?.visualViewport;
  if (!viewport) return area.bottom;
  return Math.min(area.bottom, viewport.offsetTop + viewport.height);
}

/**
 * Scrolls `range` into the middle of every scroll area from the text up to
 * `root`, where it is not in view already.
 */
export function scrollRangeIntoView(range: Range, root: HTMLElement): void {
  const win = root.ownerDocument.defaultView;
  let element = range.startContainer.parentElement;
  while (element) {
    const text = range.getBoundingClientRect();
    const area = element.getBoundingClientRect();
    const bottom = visibleBottom(area, win);
    if (
      element.scrollHeight > element.clientHeight &&
      (text.top < area.top + MARGIN_PX || text.bottom > bottom - MARGIN_PX)
    ) {
      element.scrollTop += (text.top + text.bottom - area.top - bottom) / 2;
    }
    if (
      element.scrollWidth > element.clientWidth &&
      (text.left < area.left || text.right > area.right)
    ) {
      element.scrollLeft +=
        (text.left + text.right - area.left - area.right) / 2;
    }
    if (element === root) return;
    element = element.parentElement;
  }
}
