import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Menu } from "obsidian";
import {
  installObsidianDomPolyfills,
  installWindowNodePolyfills,
} from "../../../test-dom-polyfills";
import { showSaveOptionsMenu } from "../../../../../src/components/article-list/utils/save-options-menu";

describe("showSaveOptionsMenu", () => {
  const handlers = { onDefaultSave: vi.fn(), onCustomSave: vi.fn() };
  let anchor: HTMLElement;

  beforeEach(() => {
    installObsidianDomPolyfills();
    anchor = document.body.createDiv();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it("puts a surface-specific entry before the two save choices", () => {
    const onCustomSave = vi.fn();
    showSaveOptionsMenu(new MouseEvent("click"), anchor, {
      ...handlers,
      onCustomSave,
      extraItems: (menu) => {
        menu.addItem((item) =>
          item.setTitle("Undo delete").setIcon("rotate-ccw"),
        );
      },
    });

    // The Reader view's own Save menu lists the podcast audio action first, so
    // the inline reader must not read the other way round (#1911).
    expect(Menu.lastItems.map((item) => item.title)).toEqual([
      "Undo delete",
      "Save with default settings",
      "Save to custom folder...",
    ]);

    Menu.lastItems[2]?.trigger?.();
    expect(onCustomSave).toHaveBeenCalledWith("save");
  });

  it("offers the saved note and a copy when the article is already saved", () => {
    const openSavedNote = vi.fn();
    const onCustomSave = vi.fn();
    showSaveOptionsMenu(new MouseEvent("click"), anchor, {
      ...handlers,
      onCustomSave,
      isSaved: true,
      openSavedNote,
      extraItems: (menu) => {
        menu.addItem((item) =>
          item.setTitle("Delete podcast download").setIcon("trash-2"),
        );
      },
    });

    expect(Menu.lastItems.map((item) => item.title)).toEqual([
      "Delete podcast download",
      "Open saved note",
      "Save a copy with a custom template…",
    ]);
    Menu.lastItems[1]?.trigger?.();
    expect(openSavedNote).toHaveBeenCalledOnce();

    // The copy entry says copy, so it must ask for a copy: a surface that
    // forwards the intent cannot quietly save over the note (#1948).
    Menu.lastItems[2]?.trigger?.();
    expect(onCustomSave).toHaveBeenCalledWith("copy");
  });

  it("opens at the mouse position for a click in the main window", () => {
    const atMouse = vi.spyOn(Menu.prototype, "showAtMouseEvent");
    const atPosition = vi.spyOn(Menu.prototype, "showAtPosition");

    showSaveOptionsMenu(new MouseEvent("click"), anchor, handlers);

    expect(atMouse).toHaveBeenCalledOnce();
    expect(atPosition).not.toHaveBeenCalled();
  });

  it("opens at the mouse position for a click in a popout window", () => {
    const frame = document.body.createEl("iframe");
    const popout = frame.contentWindow as Window & typeof window;
    installWindowNodePolyfills(popout);
    const click = new popout.MouseEvent("click", { view: popout });
    expect(click instanceof MouseEvent).toBe(false);
    const atMouse = vi.spyOn(Menu.prototype, "showAtMouseEvent");
    const atPosition = vi.spyOn(Menu.prototype, "showAtPosition");

    showSaveOptionsMenu(click, anchor, handlers);

    expect(atMouse).toHaveBeenCalledOnce();
    expect(atPosition).not.toHaveBeenCalled();
  });

  it("opens below the button, in the button's own window, for a key press", () => {
    const atMouse = vi.spyOn(Menu.prototype, "showAtMouseEvent");
    const atPosition = vi.spyOn(Menu.prototype, "showAtPosition");

    showSaveOptionsMenu(new KeyboardEvent("keydown"), anchor, handlers);

    expect(atMouse).not.toHaveBeenCalled();
    expect(atPosition).toHaveBeenCalledWith(
      expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }),
      anchor.ownerDocument,
    );
  });
});
