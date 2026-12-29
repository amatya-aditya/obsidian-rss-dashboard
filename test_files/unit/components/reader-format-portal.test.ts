import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { createReaderFormatPortal } from "../../../src/utils/reader-format-portal";
import { readerMaxWidth } from "../../../src/utils/reader-text-width";
import type { ReaderFormatSettings } from "../../../src/types/types";

installObsidianDomPolyfills();

type ObsidianHTMLElement = HTMLElement & {
  createDiv: (cls?: string) => HTMLDivElement;
};

function setMatchMedia(matches: boolean): void {
  window.matchMedia = ((query: string) => {
    return {
      matches,
      media: query,
      onchange: null,
      addListener: () => {
        // deprecated
      },
      removeListener: () => {
        // deprecated
      },
      addEventListener: () => {
        // no-op
      },
      removeEventListener: () => {
        // no-op
      },
      dispatchEvent: () => false,
    } as MediaQueryList;
  }) as typeof window.matchMedia;
}

function createFormat(
  overrides: Partial<ReaderFormatSettings> = {},
): ReaderFormatSettings {
  return {
    textAlign: "justify",
    paragraphWidth: 100,
    fontScalePct: 100,
    lineHeightPct: 140,
    fontFamily: "default",
    paragraphSpacing: "default",
    colors: "default",
    ...overrides,
  };
}

describe("createReaderFormatPortal", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("creates a desktop portal and fires change callbacks", () => {
    setMatchMedia(false);

    const anchor = (document.body as ObsidianHTMLElement).createDiv();
    const format = createFormat({ textAlign: "justify" });
    const defaults = createFormat();

    const applyFormat = vi.fn();
    const scheduleSave = vi.fn();
    const flushSave = vi.fn();
    const openReaderDisplaySettings = vi.fn();

    const handle = createReaderFormatPortal({
      anchor,
      format,
      defaults,
      applyFormat,
      scheduleSave,
      flushSave,
      openReaderDisplaySettings,
    });

    const portal = document.body.querySelector(
      ".rss-reader-format-dropdown-portal",
    );
    expect(portal).toBeTruthy();
    expect(
      document.body.querySelector(".rss-reader-format-sheet-backdrop"),
    ).toBeNull();

    expect(portal?.textContent).toContain("Theme");
    expect(portal?.textContent).not.toContain("Paragraph width");

    const fontScaleValue = portal?.querySelector(
      ".rss-reader-format-row[data-setting='fontScalePct'] .rss-reader-format-value",
    ) as HTMLElement | null;
    expect(fontScaleValue?.textContent).toBe("100%");

    const fontScaleIncrease = portal?.querySelector(
      ".rss-reader-format-row[data-setting='fontScalePct'] .rss-reader-format-stepper-increase",
    ) as HTMLElement | null;
    expect(fontScaleIncrease).toBeTruthy();
    fontScaleIncrease?.dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );

    expect(format.fontScalePct).toBe(110);
    expect(fontScaleValue?.textContent).toBe("110%");
    expect(applyFormat).toHaveBeenCalledTimes(1);
    expect(scheduleSave).toHaveBeenCalledTimes(1);

    const lineHeightDecrease = portal?.querySelector(
      ".rss-reader-format-row[data-setting='lineHeightPct'] .rss-reader-format-stepper-decrease",
    ) as HTMLElement | null;
    expect(lineHeightDecrease).toBeTruthy();
    lineHeightDecrease?.dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );

    expect(format.lineHeightPct).toBe(130);
    expect(applyFormat).toHaveBeenCalledTimes(2);
    expect(scheduleSave).toHaveBeenCalledTimes(2);

    const fontFamilyButtons = Array.from(
      portal?.querySelectorAll("[data-setting='fontFamily'] button") ?? [],
    ) as unknown as HTMLElement[];
    expect(
      fontFamilyButtons.map((button) => button.textContent?.trim()),
    ).toEqual(["Theme", "Serif", "Sans", "Mono"]);

    const serifButton = fontFamilyButtons.find(
      (button) => button.dataset.value === "serif",
    );
    serifButton?.click();
    expect(format.fontFamily).toBe("serif");
    expect(applyFormat).toHaveBeenCalledTimes(3);
    expect(scheduleSave).toHaveBeenCalledTimes(3);

    const settingsButton = portal?.querySelector(
      ".rss-reader-format-settings-button",
    ) as HTMLElement | null;
    expect(settingsButton).toBeTruthy();
    settingsButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(openReaderDisplaySettings).toHaveBeenCalledTimes(1);

    handle.close(true);
    expect(flushSave).toHaveBeenCalled();
    expect(
      document.body.querySelector(".rss-reader-format-dropdown-portal"),
    ).toBeNull();
  });

  it("renders every icon control as a native, named button", () => {
    setMatchMedia(false);

    createReaderFormatPortal({
      anchor: (document.body as ObsidianHTMLElement).createDiv(),
      format: createFormat(),
      defaults: createFormat(),
      applyFormat: vi.fn(),
      scheduleSave: vi.fn(),
      flushSave: vi.fn(),
      openReaderDisplaySettings: vi.fn(),
    });

    const iconButtons = Array.from(
      document.body.querySelectorAll<HTMLElement>(
        ".rss-reader-format-icon-button",
      ),
    );

    expect(iconButtons.map((el) => el.getAttribute("aria-label"))).toEqual([
      "Reset reader format",
      "Open reader display settings",
      "Close text settings",
      "Decrease font size",
      "Increase font size",
      "Decrease line height",
      "Increase line height",
      "Decrease text width",
      "Increase text width",
    ]);
    iconButtons.forEach((el) => {
      expect(el.tagName).toBe("BUTTON");
      expect(el.getAttribute("type")).toBe("button");
      expect(el.hasAttribute("role")).toBe(false);
      expect(el.hasAttribute("tabindex")).toBe(false);
    });
  });

  it("resets the quick controls back to defaults", () => {
    setMatchMedia(false);

    const anchor = (document.body as ObsidianHTMLElement).createDiv();
    const format = createFormat({
      fontScalePct: 150,
      lineHeightPct: 180,
      fontFamily: "mono",
      textAlign: "left",
      paragraphSpacing: "loose",
    });
    const defaults = createFormat();

    const applyFormat = vi.fn();
    const scheduleSave = vi.fn();

    createReaderFormatPortal({
      anchor,
      format,
      defaults,
      applyFormat,
      scheduleSave,
      flushSave: vi.fn(),
      openReaderDisplaySettings: vi.fn(),
    });

    const portal = document.body.querySelector(
      ".rss-reader-format-dropdown-portal",
    );
    const resetButton = portal?.querySelector(
      ".rss-reader-format-reset-button",
    ) as HTMLElement | null;
    expect(resetButton).toBeTruthy();

    resetButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(format.fontScalePct).toBe(defaults.fontScalePct);
    expect(format.lineHeightPct).toBe(defaults.lineHeightPct);
    expect(format.fontFamily).toBe(defaults.fontFamily);

    const fontScaleValue = portal?.querySelector(
      ".rss-reader-format-row[data-setting='fontScalePct'] .rss-reader-format-value",
    ) as HTMLElement | null;
    expect(fontScaleValue?.textContent).toBe("100%");

    const pressed = Array.from(
      portal?.querySelectorAll("button[aria-pressed='true']") ?? [],
    ).map((button) => button.textContent);
    expect(pressed).toEqual(["Theme", "Theme", "Justify", "Theme"]);
    expect(applyFormat).toHaveBeenCalledTimes(1);
    expect(scheduleSave).toHaveBeenCalledTimes(1);
  });

  it("creates a mobile sheet with backdrop and closes on backdrop click", () => {
    setMatchMedia(true);

    const anchor = (document.body as ObsidianHTMLElement).createDiv();
    const format = createFormat();
    const defaults = createFormat();
    const flushSave = vi.fn();

    createReaderFormatPortal({
      anchor,
      format,
      defaults,
      applyFormat: vi.fn(),
      scheduleSave: vi.fn(),
      flushSave,
      openReaderDisplaySettings: vi.fn(),
    });

    expect(
      document.body.querySelector(".rss-reader-format-dropdown-portal"),
    ).toBeTruthy();
    const backdrop = document.body.querySelector(
      ".rss-reader-format-sheet-backdrop",
    );
    expect(backdrop).toBeTruthy();

    (backdrop as HTMLElement)?.dispatchEvent(new MouseEvent("click"));
    expect(flushSave).toHaveBeenCalled();
    expect(
      document.body.querySelector(".rss-reader-format-dropdown-portal"),
    ).toBeNull();
  });

  it("changes the alignment and the paragraph spacing", () => {
    setMatchMedia(false);
    const format = createFormat();
    const applyFormat = vi.fn();
    createReaderFormatPortal({
      anchor: document.body.createDiv(),
      format,
      defaults: createFormat(),
      applyFormat,
      scheduleSave: vi.fn(),
      flushSave: vi.fn(),
      openReaderDisplaySettings: vi.fn(),
    });
    const click = (value: string) =>
      document.body
        .querySelector<HTMLElement>(`button[data-value='${value}']`)
        ?.click();

    click("left");
    click("loose");
    click("loose");

    expect(format).toMatchObject({
      textAlign: "left",
      paragraphSpacing: "loose",
    });
    expect(applyFormat).toHaveBeenCalledTimes(2);
  });

  it("closes from the panel, saves, and returns focus to the text button", () => {
    setMatchMedia(true);
    const anchor = document.body.createEl("button");
    const flushSave = vi.fn();
    createReaderFormatPortal({
      anchor,
      format: createFormat(),
      defaults: createFormat(),
      applyFormat: vi.fn(),
      scheduleSave: vi.fn(),
      flushSave,
      openReaderDisplaySettings: vi.fn(),
    });

    document.body
      .querySelector<HTMLElement>(".rss-reader-format-close-button")
      ?.click();

    expect(
      document.body.querySelector(".rss-reader-format-dropdown-portal"),
    ).toBeNull();
    expect(flushSave).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(anchor);
  });

  it("keeps the phone sheet above Obsidian's bottom buttons", () => {
    setMatchMedia(true);
    const navbar = document.body.createDiv({ cls: "mobile-navbar" });
    vi.spyOn(navbar, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, window.innerHeight - 70, 390, 70),
    );
    createReaderFormatPortal({
      anchor: document.body.createDiv(),
      format: createFormat(),
      defaults: createFormat(),
      applyFormat: vi.fn(),
      scheduleSave: vi.fn(),
      flushSave: vi.fn(),
      openReaderDisplaySettings: vi.fn(),
    });

    expect(
      document.body.querySelector<HTMLElement>(
        ".rss-reader-format-dropdown-portal",
      )?.style.bottom,
    ).toBe("78px");
  });

  it("changes the colors, and steps the width from a value between presets", () => {
    setMatchMedia(false);
    const format = createFormat({ paragraphWidth: 80 });
    createReaderFormatPortal({
      anchor: document.body.createDiv(),
      format,
      defaults: createFormat(),
      applyFormat: vi.fn(),
      scheduleSave: vi.fn(),
      flushSave: vi.fn(),
      openReaderDisplaySettings: vi.fn(),
    });
    document.body
      .querySelector<HTMLElement>("button[data-value='sepia']")
      ?.click();
    expect(format.colors).toBe("sepia");

    const width = "[data-setting='paragraphWidth'] ";
    document.body
      .querySelector<HTMLElement>(`${width}.rss-reader-format-stepper-decrease`)
      ?.click();
    expect(format.paragraphWidth).toBe(75);
  });

  it("has no text width on a phone, which always uses the full width", () => {
    setMatchMedia(true);
    createReaderFormatPortal({
      anchor: document.body.createDiv(),
      format: createFormat(),
      defaults: createFormat(),
      applyFormat: vi.fn(),
      scheduleSave: vi.fn(),
      flushSave: vi.fn(),
      openReaderDisplaySettings: vi.fn(),
    });
    expect(
      document.body.querySelector("[data-setting='paragraphWidth']"),
    ).toBeNull();
    expect(readerMaxWidth(50)).toContain("min(100% - 4px, 480px)");
  });
});
