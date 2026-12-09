import { Menu, type MenuItem } from "obsidian";

export const SAVE_DEFAULT_TITLE = "Save with default settings";
export const SAVE_CUSTOM_TITLE = "Save to custom folder...";

/** Lets a Custom save dialog drive the Save button's spinner while it saves. */
export interface CustomSaveHooks {
  onSavingChange: (saving: boolean) => void;
}

export interface SaveOptionHandlers {
  onDefaultSave: () => void;
  onCustomSave: () => void;
  /**
   * Extra entries for a surface whose save menu also carries the podcast audio
   * action (#1911). Runs after the two save choices.
   */
  extraItems?: (menu: Menu) => void;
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
  menu.addItem((item: MenuItem) => {
    item
      .setTitle(SAVE_DEFAULT_TITLE)
      .setIcon("save")
      .onClick(() => handlers.onDefaultSave());
  });
  menu.addItem((item: MenuItem) => {
    item
      .setTitle(SAVE_CUSTOM_TITLE)
      .setIcon("folder")
      .onClick(() => handlers.onCustomSave());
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
