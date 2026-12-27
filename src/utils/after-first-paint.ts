/**
 * Runs `callback` once the browser has painted `el`'s current state. An
 * animation that starts in the frame that also builds a large panel loses its
 * first frames; one that starts after that frame does not (#2292).
 */
export function afterFirstPaint(el: HTMLElement, callback: () => void): void {
  const view = el.ownerDocument.defaultView ?? window;
  view.requestAnimationFrame(() => {
    view.requestAnimationFrame(callback);
  });
}
