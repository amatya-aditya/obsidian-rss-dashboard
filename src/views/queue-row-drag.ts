/** How close to the list's edge a held row makes the list scroll. */
const SCROLL_EDGE_PX = 48;
const SCROLL_STEP_PX = 8;
const SCROLL_INTERVAL_MS = 16;

export interface QueueRowDragOptions {
  handleEl: HTMLElement;
  /** The element that holds only the rows. */
  listEl: HTMLElement;
  scrollEl: HTMLElement;
  onStart: () => void;
  /** Called once per drag; `moved` is false when the row is where it was. */
  onEnd: (moved: boolean) => void;
}

/** Lets the mouse, a pen or a finger move `rowEl` in its list by its handle. */
export function attachQueueRowDrag(
  rowEl: HTMLElement,
  options: QueueRowDragOptions,
): void {
  const { handleEl, listEl, scrollEl, onStart, onEnd } = options;
  let pointerId: number | null = null;
  let pointerY = 0;
  let timer: number | null = null;
  let nextAtStart: Element | null = null;

  // Moves the neighbors, because moving the row itself would end the capture.
  const place = (): void => {
    const middleOf = (el: Element): number => {
      const { top, height } = el.getBoundingClientRect();
      return top + height / 2;
    };
    let previous = rowEl.previousElementSibling;
    while (previous && pointerY < middleOf(previous)) {
      rowEl.after(previous);
      previous = rowEl.previousElementSibling;
    }
    let next = rowEl.nextElementSibling;
    while (next && pointerY > middleOf(next)) {
      rowEl.before(next);
      next = rowEl.nextElementSibling;
    }
  };

  const scrollAtEdge = (): void => {
    const { top, bottom } = scrollEl.getBoundingClientRect();
    if (pointerY < top + SCROLL_EDGE_PX) scrollEl.scrollTop -= SCROLL_STEP_PX;
    else if (pointerY > bottom - SCROLL_EDGE_PX) {
      scrollEl.scrollTop += SCROLL_STEP_PX;
    } else return;
    place();
  };

  const finish = (keeps: boolean): void => {
    if (pointerId === null) return;
    pointerId = null;
    if (timer !== null) window.clearInterval(timer);
    timer = null;
    rowEl.removeClass("is-dragging");
    if (!keeps) listEl.insertBefore(rowEl, nextAtStart);
    onEnd(keeps && rowEl.nextElementSibling !== nextAtStart);
  };

  handleEl.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || pointerId !== null) return;
    // Keeps the press from also being a swipe, a long press or a selection.
    event.preventDefault();
    event.stopPropagation();
    pointerId = event.pointerId;
    pointerY = event.clientY;
    nextAtStart = rowEl.nextElementSibling;
    handleEl.setPointerCapture?.(event.pointerId);
    handleEl.focus({ preventScroll: true });
    rowEl.addClass("is-dragging");
    timer = window.setInterval(scrollAtEdge, SCROLL_INTERVAL_MS);
    onStart();
  });
  handleEl.addEventListener("pointermove", (event) => {
    if (event.pointerId !== pointerId) return;
    pointerY = event.clientY;
    place();
  });
  handleEl.addEventListener("pointerup", (event) => {
    if (event.pointerId === pointerId) finish(true);
  });
  handleEl.addEventListener("pointercancel", (event) => {
    if (event.pointerId === pointerId) finish(false);
  });
}
