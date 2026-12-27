/** Touch time before a row's menu opens (#2292). */
export const LONG_PRESS_MS = 400;

/** A finger is never fully still, so smaller moves keep the press alive. */
const MOVE_TOLERANCE_PX = 8;

/**
 * Opens a context menu after a touch press on `targetEl`. `onLongPress` gets a
 * synthetic `contextmenu` event at the touch point. The caller keeps its own
 * `contextmenu` listener for the mouse and the keyboard.
 *
 * Returns a function that tells if the current press already opened the menu.
 */
export function attachLongPress(
  targetEl: HTMLElement,
  onLongPress: (event: MouseEvent) => void,
): () => boolean {
  let timer: number | null = null;
  let triggered = false;
  let touchPress = false;
  let startX = 0;
  let startY = 0;

  const clearTimer = () => {
    if (timer === null) return;
    window.clearTimeout(timer);
    timer = null;
  };

  targetEl.addEventListener("pointerdown", (event: PointerEvent) => {
    clearTimer();
    triggered = false;
    touchPress = event.pointerType !== "mouse";
    if (!touchPress) return;

    startX = event.clientX;
    startY = event.clientY;
    timer = window.setTimeout(() => {
      timer = null;
      // A refresh can replace the row while the finger is still down.
      if (!targetEl.isConnected) return;
      triggered = true;
      onLongPress(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: startX,
          clientY: startY,
        }),
      );
    }, LONG_PRESS_MS);
  });

  // Obsidian (iPhone) and Android send their own contextmenu later in the same
  // press. Whichever comes first opens the menu, and the other is dropped
  // (#2208). Capture runs before the row's own contextmenu listener.
  targetEl.addEventListener(
    "contextmenu",
    (event) => {
      if (!touchPress) return;
      if (triggered) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      clearTimer();
      triggered = true;
    },
    true,
  );

  targetEl.addEventListener("pointerup", clearTimer);
  targetEl.addEventListener("pointercancel", clearTimer);
  targetEl.addEventListener("pointermove", (event: PointerEvent) => {
    const moved = Math.hypot(event.clientX - startX, event.clientY - startY);
    if (moved > MOVE_TOLERANCE_PX) clearTimer();
  });

  // Lifting the finger soon after the menu opened still counts as a tap to the
  // browser, and its mouse events would close the menu again.
  targetEl.addEventListener(
    "touchend",
    (event) => {
      if (triggered && event.cancelable) event.preventDefault();
    },
    { passive: false },
  );

  // Capture also covers buttons inside the row.
  targetEl.addEventListener(
    "click",
    (event) => {
      if (!triggered) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      triggered = false;
    },
    true,
  );

  return () => triggered;
}
