import { setIcon } from "obsidian";
import { getPinnedTop } from "./dashboard-status-bar";

const BUTTON_CLASS = "rss-dashboard-late-articles-button";

/**
 * Shows, updates or removes the button that says how many articles arrived
 * after the list was drawn (#2364). It floats over the top of the list, so it
 * never moves the rows.
 */
export function updateLateArticlesButton(
  articlesEl: HTMLElement,
  count: number,
  onShow: () => void,
): void {
  const parent = getPinnedTop(articlesEl);
  const existing = parent?.querySelector<HTMLElement>(`.${BUTTON_CLASS}`);
  if (!parent || count === 0) {
    existing?.remove();
    return;
  }
  const label = `${count} new article${count === 1 ? "" : "s"}`;
  if (existing) {
    existing
      .querySelector(".rss-dashboard-late-articles-label")
      ?.setText(label);
    return;
  }
  const button = parent.createEl("button", {
    cls: BUTTON_CLASS,
    attr: { type: "button" },
  });
  setIcon(
    button.createSpan({
      cls: "rss-dashboard-late-articles-icon",
      attr: { "aria-hidden": "true" },
    }),
    "arrow-up",
  );
  button.createSpan({ cls: "rss-dashboard-late-articles-label", text: label });
  button.addEventListener("click", onShow);
}
