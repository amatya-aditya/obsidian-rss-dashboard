import { setIcon } from "obsidian";
import type { FeedItem } from "../types/types";
import { createIconButton } from "../utils/icon-button";
import {
  attachRovingToolbar,
  type RovingToolbar,
} from "../utils/roving-toolbar";

export interface ReaderToolbarOptions {
  /** Tells the tab Reader's toolbar from the inline one in tests. */
  region: string;
  /** The article on screen, or null while the Reader is still empty. */
  item: FeedItem | null;
  saveLabel: string;
  onSave: (event: MouseEvent, button: HTMLElement) => void;
  onToggleRead: () => void;
  onToggleStar: () => void;
  onTags: (button: HTMLElement) => void;
  onFormat: (button: HTMLElement) => void;
  onMenu: (button: HTMLElement) => void;
}

export interface ReaderToolbar {
  saveButton: HTMLButtonElement;
  readButton: HTMLButtonElement;
  starButton: HTMLButtonElement;
  tagsButton: HTMLButtonElement;
  menuButton: HTMLButtonElement;
  roving: RovingToolbar;
}

/** Shows an article's read state on the toolbar's read button. */
export function syncReaderReadButton(
  button: HTMLElement,
  isRead: boolean | undefined,
): void {
  const read = Boolean(isRead);
  setIcon(button, read ? "check-circle" : "circle");
  button.classList.toggle("read", read);
  button.classList.toggle("unread", !read);
}

/**
 * Shows an article's star state on the toolbar's star button. The name stays
 * "Star/unstar article": aria-pressed carries the state.
 */
export function syncReaderStarButton(
  button: HTMLElement,
  isStarred: boolean | undefined,
): void {
  const starred = Boolean(isStarred);
  const icon = button.querySelector<HTMLElement>(".rss-reader-star-icon");
  if (icon) setIcon(icon, starred ? "star" : "star-off");
  button.classList.toggle("starred", starred);
  button.classList.toggle("unstarred", !starred);
  button.setAttribute("aria-pressed", String(starred));
}

/**
 * The action toolbar of the tab Reader and the inline Reader (#2347). It is one
 * Tab stop with arrow-key navigation (roving tabindex). Every button keeps its
 * aria-label; keyboard activation comes from the native button.
 */
export function renderReaderToolbar(
  header: HTMLElement,
  options: ReaderToolbarOptions,
): ReaderToolbar {
  const { item, region } = options;
  const actions = header.createDiv({
    cls: "rss-reader-actions",
    attr: { role: "toolbar", "aria-label": "Reader actions" },
  });

  const saveButton: HTMLButtonElement = createIconButton({
    parent: actions,
    cls: "rss-reader-action-button rss-reader-save-toggle",
    label: options.saveLabel,
    icon: "save",
    action: "save",
    region,
    onClick: (event) => options.onSave(event, saveButton),
  });
  saveButton.classList.toggle("saved", Boolean(item?.saved));

  const readButton = createIconButton({
    parent: actions,
    cls: "rss-reader-action-button rss-reader-read-toggle",
    label: "Mark as read/unread",
    icon: "circle",
    action: "read",
    region,
    onClick: () => options.onToggleRead(),
  });
  if (item) syncReaderReadButton(readButton, item.read);

  const starButton = createIconButton({
    parent: actions,
    cls: "rss-reader-action-button rss-reader-star-toggle",
    label: "Star/unstar article",
    icon: "star-off",
    action: "star",
    region,
    pressed: false,
    onClick: () => options.onToggleStar(),
  });
  starButton.empty();
  setIcon(starButton.createSpan({ cls: "rss-reader-star-icon" }), "star-off");
  setIcon(
    starButton.createSpan({ cls: "rss-reader-star-preview-icon" }),
    "star",
  );
  if (item) syncReaderStarButton(starButton, item.starred);

  const tagsButton: HTMLButtonElement = createIconButton({
    parent: actions,
    cls: "rss-reader-action-button",
    label: "Manage tags",
    icon: "tag",
    action: "tags",
    region,
    hasPopup: true,
    expanded: false,
    onClick: (event) => {
      event.stopPropagation();
      options.onTags(tagsButton);
    },
  });

  const formatButton: HTMLButtonElement = createIconButton({
    parent: actions,
    cls: "rss-reader-action-button rss-reader-format-button",
    label: "Reader settings",
    icon: "type",
    action: "format",
    region,
    hasPopup: true,
    expanded: false,
    onClick: (event) => {
      event.stopPropagation();
      options.onFormat(formatButton);
    },
  });

  const menuButton: HTMLButtonElement = createIconButton({
    parent: actions,
    cls: "rss-reader-action-button",
    label: "More actions",
    icon: "menu",
    action: "menu",
    region,
    hasPopup: "menu",
    onClick: () => options.onMenu(menuButton),
  });

  return {
    saveButton,
    readButton,
    starButton,
    tagsButton,
    menuButton,
    roving: attachRovingToolbar(actions),
  };
}
