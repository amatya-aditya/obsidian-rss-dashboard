import { Menu, Notice } from "obsidian";
import type { DisplaySettings } from "../types/types";
import { formatShortLength } from "../utils/media-length";
import { queueLength, type QueueListItem } from "../utils/queue-list";
import { addQueuePlaceItems, type QueuePlace } from "../views/queue-tab";

const SETTINGS_PAGE = "Sidebar";

export interface QueueRowHost {
  display: DisplaySettings;
  openIn: (place: QueuePlace) => void;
  /** Saves the display settings and draws the sidebar again. */
  save: () => void;
}

/** What the Queue row shows at its end, such as "2 | 30m15s" (#2318). */
export function describeQueueRow(
  items: readonly QueueListItem[],
  display: DisplaySettings,
): string {
  if (items.length === 0) return "";
  const { seconds } = queueLength(items);
  return [
    display.showQueueCount === false ? "" : String(items.length),
    display.showQueueTime === false || seconds === 0
      ? ""
      : formatShortLength(seconds),
  ]
    .filter(Boolean)
    .join(" | ");
}

export function showQueueRowMenu(
  event: MouseEvent,
  { display, openIn, save }: QueueRowHost,
): void {
  const menu = new Menu();
  addQueuePlaceItems(menu, openIn);
  menu.addSeparator();
  const addOption = (
    title: string,
    key: "showQueueCount" | "showQueueTime",
  ): void => {
    const isShown = display[key] !== false;
    menu.addItem((entry) =>
      entry
        .setTitle(title)
        .setChecked(isShown)
        .onClick(() => {
          display[key] = !isShown;
          save();
        }),
    );
  };
  addOption("Items in queue", "showQueueCount");
  addOption("Total queue time", "showQueueTime");
  menu.addSeparator();
  menu.addItem((entry) =>
    entry
      .setTitle("Hide from sidebar")
      .setIcon("eye-off")
      .onClick(() => {
        display.showQueueInSidebar = false;
        save();
        new Notice(
          `Queue hidden. You can show it again in the RSS Dashboard settings, under ${SETTINGS_PAGE}.`,
        );
      }),
  );
  menu.showAtMouseEvent(event);
}
