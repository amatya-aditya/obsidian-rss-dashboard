import { Menu, type MenuItem } from "obsidian";

export const SAVE_DEFAULT_TITLE = "Save with default settings";
export const SAVE_CUSTOM_TITLE = "Save to custom folder...";
export const SAVE_COPY_TITLE = "Save a copy with a custom template…";
export const OPEN_SAVED_NOTE_TITLE = "Open saved note";

/** Which save entry the surface showed: a first save, or a copy beside the saved note. */
export type SaveIntent = "save" | "copy";

/** Lets a Custom save dialog drive the Save button's spinner while it saves. */
export interface CustomSaveHooks {
  onSavingChange: (saving: boolean) => void;
}

export interface SaveOptionHandlers {
  onDefaultSave: () => void;
  /**
   * `intent` is which entry was clicked, so a surface cannot offer a copy and
   * then perform a save: the label and the intent come from `isSaved` together
   * (#1948).
   */
  onCustomSave: (intent: SaveIntent) => void;
  /**
   * Extra entries for a surface whose save menu also carries the podcast audio
   * action (#1911). Runs before the note choices.
   */
  extraItems?: (menu: Menu) => void;
  /** The article already has a saved note. */
  isSaved?: boolean;
  /** Opens that note; the menu offers it in place of a first save. */
  openSavedNote?: () => void;
}

/**
 * Adds the two save choices (Default save and Custom save) to a menu, after
 * any surface-specific entries. The Reader view's own Save menu puts the
 * podcast audio action first, so both readers' menus read the same way (#1911).
 */
export function addSaveOptionItems(
  menu: Menu,
  handlers: SaveOptionHandlers,
): void {
  handlers.extraItems?.(menu);
  if (handlers.isSaved && handlers.openSavedNote) {
    menu.addItem((item: MenuItem) => {
      item
        .setTitle(OPEN_SAVED_NOTE_TITLE)
        .setIcon("file-text")
        .onClick(() => handlers.openSavedNote?.());
    });
  } else {
    menu.addItem((item: MenuItem) => {
      item
        .setTitle(SAVE_DEFAULT_TITLE)
        .setIcon("save")
        .onClick(() => handlers.onDefaultSave());
    });
  }
  const intent: SaveIntent = handlers.isSaved ? "copy" : "save";
  menu.addItem((item: MenuItem) => {
    item
      .setTitle(handlers.isSaved ? SAVE_COPY_TITLE : SAVE_CUSTOM_TITLE)
      .setIcon(handlers.isSaved ? "copy" : "folder")
      .onClick(() => handlers.onCustomSave(intent));
  });
}

/**
 * Opens a menu with the two save choices at the click, or below the anchor for
 * a key press. `instanceOf` matches a click from a popout window, whose
 * MouseEvent is not this window's, so the menu opens in the window clicked.
 */
export function showSaveOptionsMenu(
  event: UIEvent,
  anchor: HTMLElement,
  handlers: SaveOptionHandlers,
): void {
  const menu = new Menu();
  addSaveOptionItems(menu, handlers);
  if (event.instanceOf(MouseEvent)) {
    menu.showAtMouseEvent(event);
    return;
  }
  const rect = anchor.getBoundingClientRect();
  menu.showAtPosition({ x: rect.left, y: rect.bottom }, anchor.ownerDocument);
}
