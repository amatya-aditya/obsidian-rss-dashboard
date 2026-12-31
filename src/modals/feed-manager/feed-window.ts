import type { Setting } from "obsidian";
import { createIconButton } from "../../utils/icon-button";

export type FeedWindowTab = "feed" | "options" | "rules";

const TABS: Array<[id: FeedWindowTab, name: string]> = [
  ["feed", "Feed"],
  ["options", "Options"],
  ["rules", "Rules"],
];

export interface FeedWindowTabs {
  readonly panels: Record<FeedWindowTab, HTMLElement>;
  select(id: FeedWindowTab): void;
  setRuleCount(count: number): void;
}

let nextId = 0;

/**
 * The tabs of the Add feed and Edit feed windows. The three panels share one
 * scroll area of a fixed size, so the window and its buttons stay in place.
 */
export function renderFeedWindowTabs(
  contentEl: HTMLElement,
  initial: FeedWindowTab = "feed",
): FeedWindowTabs {
  const base = `rss-feed-window-${nextId++}`;
  const tablist = contentEl.createDiv({
    cls: "rss-feed-window-tabs",
    attr: { role: "tablist", "aria-label": "Feed settings" },
  });
  const body = contentEl.createDiv({ cls: "rss-feed-window-body" });
  const buttons = {} as Record<FeedWindowTab, HTMLButtonElement>;
  const panels = {} as Record<FeedWindowTab, HTMLElement>;

  const select = (id: FeedWindowTab) => {
    for (const [tab] of TABS) {
      const selected = tab === id;
      buttons[tab].setAttribute("aria-selected", String(selected));
      buttons[tab].tabIndex = selected ? 0 : -1;
      panels[tab].hidden = !selected;
    }
    body.scrollTop = 0;
  };

  for (const [id, name] of TABS) {
    const button = tablist.createEl("button", {
      cls: "rss-feed-window-tab",
      text: name,
      attr: {
        type: "button",
        role: "tab",
        id: `${base}-${id}`,
        "aria-controls": `${base}-${id}-panel`,
      },
    });
    button.addEventListener("click", () => select(id));
    buttons[id] = button;
    panels[id] = body.createDiv({
      cls: `rss-feed-window-panel rss-feed-window-panel-${id}`,
      attr: {
        role: "tabpanel",
        id: `${base}-${id}-panel`,
        "aria-labelledby": `${base}-${id}`,
      },
    });
  }
  const ruleCount = buttons.rules.createSpan({
    cls: "rss-feed-window-tab-count",
  });

  tablist.addEventListener("keydown", (event) => {
    const ids = TABS.map(([id]) => id);
    const current = ids.findIndex((id) => buttons[id] === event.target);
    const last = ids.length - 1;
    const targets: Record<string, number> = {
      ArrowRight: current === last ? 0 : current + 1,
      ArrowLeft: current <= 0 ? last : current - 1,
      Home: 0,
      End: last,
    };
    const next = ids[targets[event.key] ?? -1];
    if (next === undefined) return;
    event.preventDefault();
    select(next);
    buttons[next].focus();
  });

  select(initial);
  return {
    panels,
    select,
    setRuleCount: (count) => {
      ruleCount.textContent = count > 0 ? String(count) : "";
    },
  };
}

/** Moves a setting's description behind an info button next to its name. */
export function addSettingHelp(setting: Setting): void {
  const { settingEl, nameEl, descEl } = setting;
  settingEl.addClass("rss-feed-window-option");
  descEl.id = `rss-feed-window-help-${nextId++}`;
  descEl.hidden = true;
  const button = createIconButton({
    parent: nameEl,
    cls: "clickable-icon rss-feed-window-help-button",
    label: `What ${nameEl.textContent ?? "this setting"} does`,
    icon: "info",
    expanded: false,
    onClick: () => {
      descEl.hidden = !descEl.hidden;
      button.setAttribute("aria-expanded", String(!descEl.hidden));
    },
  });
  button.setAttribute("aria-controls", descEl.id);
}

/** A titled group of settings on the Options tab. */
export function renderSettingGroup(
  panel: HTMLElement,
  title: string,
): HTMLElement {
  const group = panel.createDiv({ cls: "rss-feed-window-group" });
  group.createEl("h3", { cls: "rss-feed-window-group-title", text: title });
  return group;
}
