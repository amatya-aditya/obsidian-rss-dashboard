/** A hidden window draws no frames, so work does not wait longer than this. */
const NO_FRAME_WAIT_MS = 1000;

/**
 * Resolves once the changes made so far are on screen, so slow work after it
 * does not hold them back.
 */
export function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    const fallback = window.setTimeout(resolve, NO_FRAME_WAIT_MS);
    window.requestAnimationFrame(() =>
      window.setTimeout(() => {
        window.clearTimeout(fallback);
        resolve();
      }, 0),
    );
  });
}
