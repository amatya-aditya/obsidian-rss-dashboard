import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReaderSettingsModal } from "../../../src/modals/reader-settings-modal";
import type { DisplaySettingsPagePlugin } from "../../../src/settings/display-search-definitions";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

const ROWS = [
  "Show fetched content first",
  "Font size",
  "Line height",
  "Font",
  "Alignment",
  "Paragraph spacing",
  "Text width",
  "Reading colors",
  "Reset reader format",
];

const flush = (): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, 0));

function openModal() {
  const plugin = {
    app: {},
    settings: structuredClone(DEFAULT_SETTINGS),
    isStorageWriteBlocked: false,
    isReadOnlyStorage: false,
    saveSettings: vi.fn(async () => {}),
    applyReaderFormatToOpenViews: vi.fn(async () => {}),
  };
  const opener = document.body.appendChild(createEl("button"));
  opener.focus();
  const modal = new ReaderSettingsModal(
    plugin as unknown as DisplaySettingsPagePlugin,
  );
  modal.open();
  return { modal, plugin, opener };
}

function row(modal: ReaderSettingsModal, name: string): HTMLElement {
  const found = Array.from(
    modal.contentEl.querySelectorAll<HTMLElement>(".setting-item"),
  ).find((el) => el.querySelector(".setting-item-name")?.textContent === name);
  if (!found) throw new Error(`Missing row: ${name}`);
  return found;
}

function choose(modal: ReaderSettingsModal, name: string, value: string): void {
  const select = row(modal, name).querySelector("select") as HTMLSelectElement;
  select.value = value;
  select.dispatchEvent(new Event("change"));
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
});

afterEach(() => {
  document.body.empty();
});

describe("Reader settings modal", () => {
  it("shows the eight Reader preferences and Reset reader format", () => {
    const { modal } = openModal();

    expect(modal.titleEl.textContent).toBe("Reader settings");
    expect(
      Array.from(modal.contentEl.querySelectorAll(".setting-item-name")).map(
        (el) => el.textContent,
      ),
    ).toEqual(ROWS);
  });

  it("saves a change and applies it to open readers", async () => {
    const { modal, plugin } = openModal();

    choose(modal, "Font size", "150");
    await flush();

    expect(plugin.settings.readerFormat.fontScalePct).toBe(150);
    expect(plugin.saveSettings).toHaveBeenCalled();
    expect(plugin.applyReaderFormatToOpenViews).toHaveBeenCalled();
  });

  it("resets the reader format and redraws with the defaults", async () => {
    const { modal, plugin } = openModal();
    choose(modal, "Alignment", "left");
    await flush();

    const reset = row(modal, "Reset reader format").querySelector("button");
    reset?.focus();
    reset?.click();
    await flush();

    expect(plugin.settings.readerFormat).toEqual(DEFAULT_SETTINGS.readerFormat);
    expect(row(modal, "Alignment").querySelector("select")?.value).toBe(
      DEFAULT_SETTINGS.readerFormat.textAlign,
    );
    expect(document.activeElement).toBe(
      row(modal, "Reset reader format").querySelector("button"),
    );
  });

  it.each([
    ["read-only storage", true, "vault storage is read-only"],
    ["arriving files", false, "synced files are arriving"],
  ])(
    "accepts no change once %s blocks an already open modal",
    async (_, readOnly, reason) => {
      const { modal, plugin } = openModal();
      plugin.isStorageWriteBlocked = true;
      plugin.isReadOnlyStorage = readOnly;
      row(modal, "Font size").querySelector("select")?.focus();

      choose(modal, "Font size", "150");
      await flush();

      expect(plugin.saveSettings).not.toHaveBeenCalled();
      const select = row(modal, "Font size").querySelector("select");
      expect(select?.disabled).toBe(true);
      expect(select?.value).toBe("100");
      expect(row(modal, "Font size").textContent).toContain(reason);
      // The focused control is now disabled, so the dialog itself holds focus.
      expect(document.activeElement).toBe(modal.containerEl);
    },
  );

  it("does not reset once storage becomes blocked", async () => {
    const { modal, plugin } = openModal();
    plugin.settings.readerFormat.textAlign = "left";
    plugin.isStorageWriteBlocked = true;

    row(modal, "Reset reader format").querySelector("button")?.click();
    await flush();

    expect(plugin.settings.readerFormat.textAlign).toBe("left");
    expect(plugin.saveSettings).not.toHaveBeenCalled();
  });

  it("returns focus to where it was opened", () => {
    const { modal, opener } = openModal();

    modal.close();

    expect(document.activeElement).toBe(opener);
  });
});
