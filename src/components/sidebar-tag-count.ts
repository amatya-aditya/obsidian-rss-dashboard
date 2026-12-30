import { setIcon, setTooltip } from "obsidian";
import type { TagRowCount } from "../utils/tag-row-counts";

/** The count of a tag row, with what keyword rules hide of it, if anything. */
export function renderTagRowCount(
  row: HTMLElement,
  { shown, hidden }: TagRowCount = { shown: 0, hidden: 0 },
): void {
  const count = row.createSpan({
    text: shown.toString(),
    cls: "rss-dashboard-sidebar-tag-count",
  });
  if (hidden === 0) return;
  const extra = count.createSpan({ cls: "rss-dashboard-sidebar-tag-hidden" });
  setIcon(extra.createSpan(), "eye-off");
  extra.createSpan({ text: hidden.toString() });
  count.setAttr("role", "img");
  setTooltip(
    count,
    `${shown} ${shown === 1 ? "result" : "results"}, ${hidden} hidden by rules`,
  );
}
