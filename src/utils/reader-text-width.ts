/** The text widths that the text menu and Settings offer, in percent. */
export const READER_TEXT_WIDTHS = [50, 60, 75, 90, 100];

/**
 * CSS max-width for the article. A narrow Reader, such as a phone, always gets
 * the full width, because the setting is shared by every device (#2359).
 */
export function readerMaxWidth(widthPct: number | undefined): string {
  const pct = widthPct || 100;
  if (pct === 100) return "calc(100% - 4px)";
  return `max(${pct}%, min(100% - 4px, 480px))`;
}
