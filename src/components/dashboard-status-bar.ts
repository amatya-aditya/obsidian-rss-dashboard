import { Platform, setIcon, setTooltip, type App } from "obsidian";
import type { StatusBarItem, StatusBarItemId } from "../utils/status-bar-items";
import {
  loadVaultLocalStorage,
  saveVaultLocalStorage,
} from "../utils/vault-local-storage";

export type StatusBarMode = "simple" | "detailed";

/** Kept on the device, so a phone can stay on Simple beside a desktop (#2293). */
const STATUS_BAR_MODE_KEY = "rss-dashboard-status-bar-mode";

const BAR_SELECTOR = ".rss-dashboard-status-bar";

export function loadStatusBarMode(app: App): StatusBarMode {
  return loadVaultLocalStorage(app, STATUS_BAR_MODE_KEY) === "detailed"
    ? "detailed"
    : "simple";
}

export function saveStatusBarMode(app: App, mode: StatusBarMode): void {
  saveVaultLocalStorage(app, STATUS_BAR_MODE_KEY, mode);
}

export interface StatusBarOptions {
  mode: StatusBarMode;
  onModeChange: (mode: StatusBarMode) => void;
  /** Runs an item's own action. The opener anchors a menu it may open. */
  onAction: (id: StatusBarItemId, opener: HTMLButtonElement) => void;
  /** Lets the owner attach the dismiss gestures to the failing feeds button. */
  onFailingButton: (button: HTMLButtonElement) => void;
}

/** The block with the title bar, which sits directly before the scrolling list. */
export function getPinnedTop(articlesEl: HTMLElement): HTMLElement | null {
  const previous = articlesEl.previousElementSibling as HTMLElement | null;
  return previous?.matches(".rss-dashboard-articles-top") ? previous : null;
}

function findStatusBar(articlesEl: HTMLElement): HTMLElement | null {
  return (
    getPinnedTop(articlesEl)?.querySelector<HTMLElement>(BAR_SELECTOR) ??
    articlesEl.querySelector<HTMLElement>(BAR_SELECTOR)
  );
}

export function removeStatusBar(articlesEl: HTMLElement): void {
  findStatusBar(articlesEl)?.remove();
}

/**
 * Draws the bar under the dashboard title, replacing the one already there. The
 * title bar itself stays mounted, so an open menu or a focused search field
 * survives. Simple sits in the pinned block with the title; Detailed is the
 * first thing in the list and scrolls away with the articles.
 */
export function renderStatusBar(
  articlesEl: HTMLElement,
  items: StatusBarItem[],
  options: StatusBarOptions,
): void {
  const previous = findStatusBar(articlesEl);
  const focusedKey = getFocusedKey(previous);
  previous?.remove();

  const bar =
    options.mode === "detailed"
      ? createDetailedBar(items, options)
      : Platform.isMobile
        ? createTouchBar(items, options)
        : createSimpleBar(items, options);

  const pinned = getPinnedTop(articlesEl);
  if (pinned && options.mode === "simple") {
    pinned.append(bar);
  } else {
    articlesEl.prepend(bar);
  }

  if (focusedKey) {
    findByKey(bar, focusedKey)?.focus({ preventScroll: true });
  }
}

/** Moves focus to the mode control, which a mode change has just replaced. */
export function focusStatusBarToggle(articlesEl: HTMLElement): void {
  const bar = findStatusBar(articlesEl);
  if (bar) findByKey(bar, "toggle")?.focus({ preventScroll: true });
}

function getFocusedKey(bar: HTMLElement | null): string | null {
  const active = bar?.ownerDocument.activeElement;
  if (!bar || !active || !bar.contains(active)) return null;
  return active.getAttribute("data-status-key");
}

function findByKey(bar: HTMLElement, key: string): HTMLElement | null {
  const selector = `[data-status-key="${key}"]`;
  return bar.matches(selector) ? bar : bar.querySelector<HTMLElement>(selector);
}

function describeItem(item: StatusBarItem): string {
  const words = item.highlights
    ?.map((entry) => `${entry.text} ${entry.count}`)
    .join(", ");
  return words ? `${item.text}: ${words}` : item.text;
}

/** The filter button opens a menu; the menu updates aria-expanded itself. */
function markPopup(button: HTMLButtonElement, item: StatusBarItem): void {
  if (item.id !== "filtered") return;
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
}

function renderIcon(parent: HTMLElement, item: StatusBarItem): void {
  const icon = parent.createSpan({
    cls: "rss-dashboard-status-icon",
    attr: { "aria-hidden": "true" },
  });
  icon.classList.toggle("is-spinning", item.spinning === true);
  setIcon(icon, item.icon);
}

/** A dismissed failing feeds item leaves Simple; its line stays in Detailed. */
function isShownInSimple(item: StatusBarItem): boolean {
  return item.id !== "failing" || item.action !== undefined;
}

function createSimpleBar(
  items: StatusBarItem[],
  options: StatusBarOptions,
): HTMLElement {
  const bar = createDiv({
    cls: "rss-dashboard-status-bar is-simple",
    attr: { role: "group", "aria-label": "Dashboard status" },
  });
  createToggle(bar, options);
  for (const item of items.filter(isShownInSimple)) {
    const button = bar.createEl("button", {
      cls: `rss-dashboard-status-item is-${item.id}`,
      attr: {
        type: "button",
        // The failing feeds label also says what a click shows.
        "aria-label":
          item.id === "failing"
            ? (item.action?.name ?? item.text)
            : [describeItem(item), item.tooltip].filter(Boolean).join("\n\n"),
        "data-status-key": item.id,
      },
    });
    markPopup(button, item);
    renderIcon(button, item);
    button.createSpan({ text: item.short });
    if (item.id === "failing") options.onFailingButton(button);
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      if (item.action) {
        options.onAction(item.id, button);
      } else {
        options.onModeChange("detailed");
      }
    });
  }
  return bar;
}

/** On touch the icons sit too close to tap, so the whole row is one button. */
function createTouchBar(
  items: StatusBarItem[],
  options: StatusBarOptions,
): HTMLElement {
  const shown = items.filter(isShownInSimple);
  const bar = createEl("button", {
    cls: "rss-dashboard-status-bar is-simple is-touch",
    attr: {
      type: "button",
      "aria-label": `Show status details. ${shown.map(describeItem).join(", ")}`,
      "aria-expanded": "false",
      "data-status-key": "toggle",
    },
  });
  setIcon(
    bar.createSpan({ cls: "rss-dashboard-status-toggle" }),
    "chevron-down",
  );
  for (const item of shown) {
    const part = bar.createSpan({
      cls: `rss-dashboard-status-item is-${item.id}`,
    });
    renderIcon(part, item);
    part.createSpan({ text: item.short });
  }
  bar.addEventListener("click", (event) => {
    event.stopPropagation();
    options.onModeChange("detailed");
  });
  return bar;
}

function createDetailedBar(
  items: StatusBarItem[],
  options: StatusBarOptions,
): HTMLElement {
  const bar = createDiv({
    cls: "rss-dashboard-status-bar is-detailed",
    attr: { role: "group", "aria-label": "Dashboard status" },
  });
  createToggle(bar, options);
  const lines = bar.createDiv({ cls: "rss-dashboard-status-lines" });
  for (const item of items) renderLine(lines, item, options);
  return bar;
}

function renderLine(
  parent: HTMLElement,
  item: StatusBarItem,
  options: StatusBarOptions,
): void {
  const line = parent.createDiv({
    cls: `rss-dashboard-status-line is-${item.id}`,
  });
  renderIcon(line, item);
  // Holds the text and its link, so the link wraps along with the words.
  const body = line.createDiv({ cls: "rss-dashboard-status-body" });
  const text = body.createSpan({ cls: "rss-dashboard-status-text" });
  if (item.tooltip) setTooltip(text, item.tooltip);
  text.createSpan({ text: item.text });
  if (item.detail) {
    text.createSpan({ cls: "rss-dashboard-status-detail", text: item.detail });
  }
  for (const entry of item.highlights ?? []) {
    const chip = text.createSpan({ cls: "rss-dashboard-status-detail" });
    const dot = chip.createSpan({ cls: "rss-highlight-dot" });
    // The same variable as the <mark> tags in article text.
    dot.style.setProperty("--highlight-color", entry.color);
    chip.appendText(`${entry.text} ${entry.count}`);
  }
  if (!item.action) return;
  const link = body.createSpan({ cls: "rss-dashboard-status-link" });
  link.createSpan({
    cls: "rss-dashboard-status-divider",
    text: "|",
    attr: { "aria-hidden": "true" },
  });
  const button = link.createEl("button", {
    cls: "rss-dashboard-status-action",
    text: item.action.label,
    attr: {
      type: "button",
      "aria-label": item.action.name,
      "data-status-key": item.id,
    },
  });
  markPopup(button, item);
  if (item.id === "failing") options.onFailingButton(button);
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    options.onAction(item.id, button);
  });
}

function createToggle(bar: HTMLElement, options: StatusBarOptions): void {
  const detailed = options.mode === "detailed";
  const toggle = bar.createEl("button", {
    cls: "rss-dashboard-status-toggle",
    attr: {
      type: "button",
      "aria-label": detailed ? "Hide status details" : "Show status details",
      "aria-expanded": String(detailed),
      "data-status-key": "toggle",
    },
  });
  setIcon(toggle, detailed ? "chevron-up" : "chevron-down");
  toggle.addEventListener("click", (event) => {
    event.stopPropagation();
    options.onModeChange(detailed ? "simple" : "detailed");
  });
}
