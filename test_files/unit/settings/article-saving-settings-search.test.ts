import { beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { Setting } from "obsidian";
import type { SettingDefinitionRender } from "obsidian";
import {
  createArticleSavingSettingsPage,
  writeArticleSavingSettingValue,
  type ArticleSavingPagePlugin,
} from "../../../src/settings/article-saving-search-definitions";
import { SETTINGS_TAB_NAMES } from "../../../src/settings/tab-names";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { articleSavingPageGroups } from "./render-article-saving-page";

installObsidianDomPolyfills();

/** Group, name, and the stored value the row edits. */
const INVENTORY: [string, string, string][] = [
  ["Saving", "Save path", "defaultFolder"],
  ["Saving", "Add saved tag", "addSavedTag"],
  ["Saving", "Default save version", "saveVersion"],
  ["Saving", "Fetch timeout", "fetchTimeout"],
  ["Default template", "Default article template", "defaultTemplate"],
];

/** Stored under `articleSaving`, edited by the saved templates list. */
const EDITED_BY_THE_LIST = ["savedTemplates", "globalDefaultTemplateId"];

/** Stored under `articleSaving`, with no control on the tab before or now. */
const NEVER_HAD_A_CONTROL = ["includeFrontmatter", "frontmatterTemplate"];

function createPlugin(overrides: Record<string, unknown> = {}) {
  return {
    app: obsidian.App.createMock(),
    settings: {
      articleSaving: {
        ...DEFAULT_SETTINGS.articleSaving,
        savedTemplates: [
          { id: "t1", name: "One", template: "SAVED", defaultFolder: "One" },
        ],
      },
      feeds: [],
    },
    isStorageWriteBlocked: false,
    isReadOnlyStorage: false,
    saveSettings: vi.fn(async () => {}),
    ...overrides,
  };
}

/** Lets the click handlers' promise chains finish; none of them uses a timer. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
}

// A flat view of the row union: the assertions read whichever fields exist.
interface Row {
  name: string;
  searchable?: unknown;
  desc?: string;
  control?: { key: string; disabled?: boolean };
  render?: SettingDefinitionRender["render"];
}

function rows(plugin: ReturnType<typeof createPlugin>): [string, Row][] {
  return articleSavingPageGroups(
    plugin as unknown as ArticleSavingPagePlugin,
  ).flatMap((group) =>
    (group.items ?? []).map(
      (item) => [group.heading as string, item as Row] as [string, Row],
    ),
  );
}

function draw(plugin: ReturnType<typeof createPlugin>, name: string): Setting {
  const row = rows(plugin).find(([, item]) => item.name === name)?.[1];
  const setting = new Setting(document.body.appendChild(createDiv()));
  row?.render?.(
    setting,
    {} as Parameters<SettingDefinitionRender["render"]>[1],
  );
  return setting;
}

describe("Article saving page definitions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    document.body.empty();
  });

  it("is a page named Article saving, and the old view has no such tab", () => {
    const plugin = createPlugin();

    expect(
      createArticleSavingSettingsPage(
        plugin as unknown as ArticleSavingPagePlugin,
      ).name,
    ).toBe("Article saving");
    expect(SETTINGS_TAB_NAMES).not.toContain("Article saving");
  });

  it("lists each preference once, in its group", () => {
    const searchable = rows(createPlugin()).filter(
      ([, row]) => row.searchable !== false,
    );

    expect(searchable.map(([group, row]) => [group, row.name])).toEqual(
      INVENTORY.map(([group, name]) => [group, name]),
    );
    for (const [, row] of searchable) {
      const stored = INVENTORY.find(([, name]) => name === row.name)?.[2];
      if (row.control) expect(row.control.key).toBe(`articleSaving.${stored}`);
    }
  });

  it("accounts for every stored Article saving value, so a new one needs a row", () => {
    // Equality, so a value in neither list fails and a stale entry fails too.
    expect(
      [
        ...INVENTORY.map(([, , key]) => key),
        ...EDITED_BY_THE_LIST,
        ...NEVER_HAD_A_CONTROL,
      ].sort(),
    ).toEqual(Object.keys(DEFAULT_SETTINGS.articleSaving).sort());
  });

  it("keeps the notes, buttons, variables and list out of Settings search", () => {
    expect(
      rows(createPlugin())
        .filter(([, row]) => row.searchable === false)
        .map(([, row]) => row.name),
    ).toEqual([
      "Template precedence",
      "Template actions",
      "Template variables",
      "Saved templates",
    ]);
  });

  it.each([
    [true, "vault storage is read-only"],
    [false, "synced files are arriving"],
  ])(
    "locks every preference while storage is blocked (read-only: %s)",
    async (isReadOnlyStorage, reason) => {
      const plugin = createPlugin({
        isStorageWriteBlocked: true,
        isReadOnlyStorage,
      });

      for (const [, row] of rows(plugin)) {
        if (row.searchable === false) continue;
        const desc = row.render
          ? draw(plugin, row.name).descEl.textContent
          : row.desc;
        expect(desc).toContain(reason);
        if (row.control) expect(row.control.disabled).toBe(true);
      }
      await writeArticleSavingSettingValue(
        plugin as unknown as ArticleSavingPagePlugin,
        "articleSaving.addSavedTag",
        false,
      );
      expect(plugin.settings.articleSaving.addSavedTag).toBe(true);
      expect(plugin.saveSettings).not.toHaveBeenCalled();
    },
  );

  it("insets every block row like a preference row, so its text lines up with theirs", () => {
    const plugin = createPlugin();

    for (const name of [
      "Template precedence",
      "Template actions",
      "Template variables",
    ]) {
      expect(
        draw(plugin, name).settingEl.querySelector(
          ".rss-dashboard-article-saving-block",
        ),
        name,
      ).not.toBeNull();
    }
  });

  it("leaves the saved templates list unpadded, because its rows carry their own inset", () => {
    const plugin = createPlugin();

    const filled = draw(plugin, "Saved templates").settingEl;
    expect(
      filled.querySelector(".rss-dashboard-saved-templates"),
    ).not.toBeNull();
    expect(
      filled.querySelector(".rss-dashboard-article-saving-block"),
    ).toBeNull();

    plugin.settings.articleSaving.savedTemplates = [];
    const empty = draw(plugin, "Saved templates").settingEl;
    expect(
      empty.querySelector(".rss-dashboard-article-saving-block"),
    ).not.toBeNull();
  });

  it("saves nothing from a save path drawn before storage became blocked", () => {
    const plugin = createPlugin({ app: { vault: {} } });
    const setting = draw(plugin, "Save path");
    const input = setting.settingEl.querySelector("input")!;
    const stored = input.value;

    plugin.isStorageWriteBlocked = true;
    input.value = "Elsewhere";
    input.dispatchEvent(new Event("input"));

    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(plugin.settings.articleSaving.defaultFolder).toBe(stored);
    expect(input.value).toBe(stored);
  });

  it("saves nothing from a template box and buttons drawn before storage became blocked", async () => {
    const plugin = createPlugin();
    const box = draw(plugin, "Default article template");
    const actions = draw(plugin, "Template actions");
    const input = box.settingEl.querySelector("textarea")!;
    const stored = input.value;

    plugin.isStorageWriteBlocked = true;
    input.value = "Elsewhere";
    input.dispatchEvent(new Event("change"));
    actions.settingEl
      .querySelectorAll("button")
      .forEach((button) => button.click());
    await settle();

    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(plugin.settings.articleSaving.defaultTemplate).toBe(stored);
    expect(input.value).toBe(stored);
  });

  it("saves nothing from the saved templates list drawn before storage became blocked", async () => {
    const plugin = createPlugin();
    const list = draw(plugin, "Saved templates");

    plugin.isStorageWriteBlocked = true;
    list.settingEl
      .querySelectorAll("button")
      .forEach((button) => button.click());
    await settle();

    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(plugin.settings.articleSaving.savedTemplates).toHaveLength(1);
  });

  it("snaps the fetch timeout back when storage became blocked after it was drawn", () => {
    const refresh = vi.fn();
    const plugin = createPlugin();
    const row = articleSavingPageGroups(
      plugin as unknown as ArticleSavingPagePlugin,
      refresh,
    )
      .flatMap((group) => group.items ?? [])
      .find((item) => (item as Row).name === "Fetch timeout") as Row;
    const setting = new Setting(document.body.appendChild(createDiv()));
    row.render?.(
      setting,
      {} as Parameters<SettingDefinitionRender["render"]>[1],
    );
    const slider = setting.settingEl.querySelector<HTMLInputElement>(
      'input[type="range"]',
    )!;

    plugin.isStorageWriteBlocked = true;
    slider.value = "25";
    slider.dispatchEvent(new Event("input"));
    slider.dispatchEvent(new Event("change"));

    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(plugin.settings.articleSaving.fetchTimeout).toBe(10);
    expect(refresh).toHaveBeenCalled();
  });
});
