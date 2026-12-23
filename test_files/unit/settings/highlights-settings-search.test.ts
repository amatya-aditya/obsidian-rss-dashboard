import { beforeEach, describe, expect, it, vi } from "vitest";
import { Setting } from "obsidian";
import type { SettingDefinitionRender } from "obsidian";
import {
  createHighlightsSettingsPage,
  readHighlightsSettingValue,
  writeHighlightsSettingValue,
  type HighlightsSettingsPagePlugin,
} from "../../../src/settings/highlights-search-definitions";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

const INVENTORY: [string, string, string][] = [
  ["Highlighting", "Enable word highlighting", "enabled"],
  ["Highlight locations", "Highlight in titles", "highlightInTitles"],
  ["Highlight locations", "Highlight in summaries", "highlightInSummaries"],
  ["Highlight locations", "Highlight in content", "highlightInContent"],
];

const EDITED_BY_THE_WORD_LIST = ["words"];
const NOT_A_PREFERENCE = ["defaultColor"];

function createPlugin(overrides: Record<string, unknown> = {}) {
  return {
    app: {},
    settings: {
      ...DEFAULT_SETTINGS,
      highlights: {
        ...DEFAULT_SETTINGS.highlights,
        words: [] as typeof DEFAULT_SETTINGS.highlights.words,
      },
    },
    isStorageWriteBlocked: false,
    isReadOnlyStorage: false,
    saveSettings: vi.fn(async () => {}),
    getActiveDashboardView: vi.fn(async () => null),
    getActiveReaderView: vi.fn(async () => null),
    ...overrides,
  };
}

interface Row {
  name: string;
  searchable?: unknown;
  desc?: string;
  control?: { key: string; disabled?: boolean };
  render?: SettingDefinitionRender["render"];
}

function rows(plugin: ReturnType<typeof createPlugin>): [string, Row][] {
  const page = createHighlightsSettingsPage(
    plugin as unknown as HighlightsSettingsPagePlugin,
  );
  return (page.items ?? []).flatMap((group) =>
    ((group as { heading?: string; items?: unknown[] }).items ?? []).map(
      (item) =>
        [(group as { heading?: string }).heading ?? "", item as Row] as [
          string,
          Row,
        ],
    ),
  );
}

describe("Highlights settings page definitions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    document.body.empty();
  });

  it("is a native page and removes Highlights from the old view", () => {
    const plugin = createPlugin();

    expect(
      createHighlightsSettingsPage(
        plugin as unknown as HighlightsSettingsPagePlugin,
      ).name,
    ).toBe("Highlights");
  });

  it("lists every stored Highlights preference once in its existing group", () => {
    const searchable = rows(createPlugin()).filter(
      ([, row]) => row.searchable !== false,
    );

    expect(searchable.map(([group, row]) => [group, row.name])).toEqual(
      INVENTORY.map(([group, name]) => [group, name]),
    );
    for (const [, row] of searchable) {
      const stored = INVENTORY.find(([, name]) => name === row.name)?.[2];
      expect(row.control?.key).toBe(`highlights.${stored}`);
    }
  });

  it("accounts for every stored highlight value", () => {
    expect(
      [
        ...INVENTORY.map(([, , key]) => key),
        ...EDITED_BY_THE_WORD_LIST,
        ...NOT_A_PREFERENCE,
      ].sort(),
    ).toEqual(Object.keys(DEFAULT_SETTINGS.highlights).sort());
  });

  it("keeps the word list and add form out of Settings search", () => {
    expect(
      rows(createPlugin())
        .filter(([, row]) => row.searchable === false)
        .map(([, row]) => row.name),
    ).toEqual([
      "Choose where to apply highlights",
      "Highlight word list",
      "New word",
    ]);
  });

  it("says the word list is empty on its own row", () => {
    const list = rows(createPlugin()).find(
      ([, row]) => row.name === "Highlight word list",
    )?.[1];
    const setting = new Setting(document.body.createDiv());

    list?.render?.(
      setting,
      {} as Parameters<SettingDefinitionRender["render"]>[1],
    );

    expect(setting.descEl.textContent).toBe("No words yet. Add one below.");
    expect(setting.controlEl.childElementCount).toBe(0);
  });

  it.each([
    [true, "vault storage is read-only"],
    [false, "synced files are arriving"],
  ])(
    "locks preferences while storage is blocked (read-only: %s)",
    async (isReadOnlyStorage, reason) => {
      const plugin = createPlugin({
        isStorageWriteBlocked: true,
        isReadOnlyStorage,
      });

      for (const [, row] of rows(plugin)) {
        if (row.searchable === false) continue;
        expect(row.desc).toContain(reason);
        expect(row.control?.disabled).toBe(true);
      }
      await writeHighlightsSettingValue(
        plugin as unknown as HighlightsSettingsPagePlugin,
        "highlights.enabled",
        true,
      );
      expect(plugin.settings.highlights.enabled).toBe(false);
      expect(plugin.saveSettings).not.toHaveBeenCalled();
    },
  );

  it("reads and writes native controls through the page store", async () => {
    const plugin = createPlugin();
    const owner = plugin as unknown as HighlightsSettingsPagePlugin;

    expect(readHighlightsSettingValue(owner, "highlights.enabled")).toBe(false);
    await writeHighlightsSettingValue(owner, "highlights.enabled", true);

    expect(plugin.settings.highlights.enabled).toBe(true);
    expect(plugin.saveSettings).toHaveBeenCalledOnce();
  });

  it("locks custom controls when storage is already blocked", () => {
    const plugin = createPlugin({
      isStorageWriteBlocked: true,
      isReadOnlyStorage: true,
    });
    const list = rows(plugin).find(
      ([, row]) => row.name === "Highlight word list",
    )?.[1];
    const form = rows(plugin).find(([, row]) => row.name === "New word")?.[1];
    const listSetting = new Setting(document.body.appendChild(createDiv()));
    const formSetting = new Setting(document.body.appendChild(createDiv()));
    list?.render?.(
      listSetting,
      {} as Parameters<SettingDefinitionRender["render"]>[1],
    );
    form?.render?.(
      formSetting,
      {} as Parameters<SettingDefinitionRender["render"]>[1],
    );

    expect(
      Array.from(listSetting.controlEl.querySelectorAll("button")).every(
        (button) => button.disabled,
      ),
    ).toBe(true);
    const formControls = Array.from(
      formSetting.controlEl.querySelectorAll<
        HTMLInputElement | HTMLButtonElement
      >("input:not([type=checkbox]), button"),
    );
    expect(formControls.every((control) => control.disabled)).toBe(true);
    expect(
      Array.from(
        formSetting.controlEl.querySelectorAll(".checkbox-container"),
      ).every((toggle) => toggle.classList.contains("is-disabled")),
    ).toBe(true);
  });

  it("rejects word-list and add-form changes after storage becomes blocked", async () => {
    const plugin = createPlugin();
    plugin.settings.highlights.words.push({
      id: "one",
      text: "alpha",
      color: "#112233",
      enabled: true,
      wholeWord: false,
      caseSensitive: false,
      createdAt: 1,
    });
    const list = rows(plugin).find(
      ([, row]) => row.name === "Highlight word list",
    )?.[1];
    const form = rows(plugin).find(([, row]) => row.name === "New word")?.[1];
    const listSetting = new Setting(document.body.appendChild(createDiv()));
    const formSetting = new Setting(document.body.appendChild(createDiv()));
    list?.render?.(
      listSetting,
      {} as Parameters<SettingDefinitionRender["render"]>[1],
    );
    form?.render?.(
      formSetting,
      {} as Parameters<SettingDefinitionRender["render"]>[1],
    );
    formSetting.controlEl.querySelector<HTMLInputElement>(
      "input[type=text]",
    )!.value = "beta";

    plugin.isStorageWriteBlocked = true;
    listSetting.controlEl.querySelector<HTMLButtonElement>("button")!.click();
    Array.from(
      formSetting.controlEl.querySelectorAll<HTMLButtonElement>("button"),
    )
      .find((button) => button.textContent === "Add word")
      ?.click();
    await Promise.resolve();

    expect(plugin.settings.highlights.words).toMatchObject([
      { text: "alpha", wholeWord: false },
    ]);
    expect(plugin.saveSettings).not.toHaveBeenCalled();
  });
});
