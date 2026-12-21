import { beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { Setting } from "obsidian";
import type { SettingDefinitionRender } from "obsidian";
import { createTagsSettingsPage } from "../../../src/settings/tags-search-definitions";
import { SETTINGS_TAB_NAMES } from "../../../src/settings/tab-names";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import type { RssDashboardSettings } from "../../../src/types/types";
import type RssDashboardPlugin from "../../../main";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

/** Group, name and the stored values the row edits. */
const INVENTORY: [string, string, string[]][] = [
  ["Auto tagging", "Tag for video articles", ["defaultVideoTags"]],
  ["Auto tagging", "Default Mastodon tag", ["defaultMastodonTags"]],
  ["Auto tagging", "Default YouTube tag", ["defaultYouTubeTags"]],
  ["Auto tagging", "Default podcast tag", ["defaultPodcastTags"]],
  ["Auto tagging", "Default RSS tag", ["defaultRssTags"]],
  ["Auto tagging", "Default smallweb tag", ["defaultSmallwebTags"]],
  ["Tag shape", "Tag shape", ["tagChipRadius"]],
  ["Tag appearance defaults", "Background", ["defaultTagColor"]],
  ["Tag appearance defaults", "Text", ["defaultTagTextColor"]],
  ["Tags editor", "Tags editor", ["availableTags"]],
];

/** Stored under `media`, written only by Reset tag names; the tab never had a control. */
const EXCLUDED = [
  "defaultVideoTag",
  "defaultYouTubeTag",
  "defaultRssTag",
  "defaultSmallwebTag",
  "defaultMastodonTag",
];

/** Every stored value that belongs to the Tags area. */
function storedTagKeys(): string[] {
  const settings = DEFAULT_SETTINGS as unknown as Record<string, unknown>;
  return [
    ...Object.keys(settings).filter((key) =>
      /^(availableTags|defaultTag)/.test(key),
    ),
    ...Object.keys(DEFAULT_SETTINGS.display).filter((key) =>
      /^tagChipRadius$/.test(key),
    ),
    ...Object.keys(DEFAULT_SETTINGS.media).filter((key) =>
      /^default\w+Tags?$/.test(key),
    ),
  ];
}

function createPlugin(overrides: Record<string, unknown> = {}) {
  const settings = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  settings.availableTags = [
    { name: "alpha", color: "#112233" },
    { name: "beta" },
  ];
  return {
    app: obsidian.App.createMock(),
    settings,
    isStorageWriteBlocked: false,
    isReadOnlyStorage: false,
    saveSettings: vi.fn(async () => {}),
    refreshOpenTagColorViews: vi.fn(async () => {}),
    ...overrides,
  };
}
type TestPlugin = ReturnType<typeof createPlugin>;

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
}

interface Row {
  name: string;
  searchable?: unknown;
  desc?: string;
  aliases?: string[];
  render?: SettingDefinitionRender["render"];
}

function groups(plugin: TestPlugin, refresh: () => void = () => {}) {
  return createTagsSettingsPage(
    plugin as unknown as RssDashboardPlugin,
    refresh,
  ).items as { heading: string; items: Row[] }[];
}

function rows(plugin: TestPlugin, refresh?: () => void): [string, Row][] {
  return groups(plugin, refresh).flatMap((group) =>
    group.items.map((item) => [group.heading, item] as [string, Row]),
  );
}

/** Draws every row of the page into one container, as Obsidian does. */
function drawAll(plugin: TestPlugin, refresh?: () => void) {
  const container = document.body.appendChild(createDiv());
  const drawn = new Map<string, Setting>();
  for (const [, row] of rows(plugin, refresh)) {
    const setting = new Setting(container).setName(row.name);
    row.render?.(
      setting,
      {} as Parameters<SettingDefinitionRender["render"]>[1],
    );
    drawn.set(row.name, setting);
  }
  return { container, drawn };
}

describe("Tags page definitions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    document.body.empty();
  });

  it("is a page named Tags, and the old view has no such tab", () => {
    const plugin = createPlugin();
    expect(
      createTagsSettingsPage(plugin as unknown as RssDashboardPlugin).name,
    ).toBe("Tags");
    expect(SETTINGS_TAB_NAMES).not.toContain("Tags");
  });

  it("lists each preference once, in its group, in the old tab's order", () => {
    const listed = rows(createPlugin()).filter(
      ([, row]) => row.searchable !== false,
    );
    expect(listed.map(([group, row]) => [group, row.name])).toEqual(
      INVENTORY.map(([group, name]) => [group, name]),
    );
  });

  it("accounts for every stored Tags value, so a new one needs a row", () => {
    expect(
      [...INVENTORY.flatMap(([, , keys]) => keys), ...EXCLUDED].sort(),
    ).toEqual(storedTagKeys().sort());
  });

  it("keeps buttons and the preview out of Settings search", () => {
    const hidden = rows(createPlugin())
      .filter(([, row]) => row.searchable === false)
      .map(([, row]) => row.name);
    expect(hidden).toEqual(
      expect.arrayContaining([
        "Preview",
        "Apply tag defaults",
        "Reset all tags to defaults",
        "Reset tag names",
      ]),
    );
  });

  it("adds aliases only for color and label", () => {
    const aliased = Object.fromEntries(
      rows(createPlugin())
        .filter(([, row]) => row.aliases)
        .map(([, row]) => [row.name, row.aliases]),
    );
    expect(aliased).toEqual({
      Background: ["color", "colour"],
      Text: ["color", "colour"],
      "Tags editor": ["label"],
    });
  });

  it("gives the editor one entry point and no row per tag", () => {
    const plugin = createPlugin();
    const editorGroup = groups(plugin).find(
      (group) => group.heading === "Tags editor",
    )!;
    expect(editorGroup.items).toHaveLength(1);
    const { drawn } = drawAll(plugin);
    const editor = drawn.get("Tags editor")!.settingEl;
    expect(
      Array.from(
        editor.querySelectorAll(".rss-dashboard-settings-tag-chip"),
      ).map((chip) => chip.textContent),
    ).toEqual(["alpha", "beta"]);
    expect(editor.textContent).toContain("Add new tag");
  });

  it("draws the shape presets and the editor once when Obsidian renders a row again", () => {
    const plugin = createPlugin();
    const container = document.body.appendChild(createDiv());
    for (const name of ["Tag shape", "Background", "Text", "Tags editor"]) {
      const row = rows(plugin).find(([, item]) => item.name === name)![1];
      const setting = new Setting(container).setName(name);
      const draw = () =>
        row.render?.(
          setting,
          {} as Parameters<SettingDefinitionRender["render"]>[1],
        );
      draw();
      draw();
    }
    expect(container.querySelectorAll(".rss-dashboard-tag-shape")).toHaveLength(
      1,
    );
    expect(
      container.querySelectorAll(".rss-dashboard-tags-editor"),
    ).toHaveLength(1);
    // Background and Text each keep one; the editor's add form has two.
    expect(
      container.querySelectorAll(".rss-dashboard-tag-opacity"),
    ).toHaveLength(4);
    expect(
      container.querySelectorAll(".rss-dashboard-settings-tag-chip"),
    ).toHaveLength(2);
  });

  it("leaves every control enabled while storage is writable", () => {
    const { container } = drawAll(createPlugin());
    const disabled = Array.from(
      container.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
        "button, input",
      ),
    ).filter((el) => el.disabled && !el.closest(".rss-dashboard-tag-defaults"));
    // Apply starts disabled until the draft differs; the auto-tag pickers
    // are enabled because there are tags to pick.
    expect(
      disabled.map((el) => el.closest(".setting-item")?.textContent ?? ""),
    ).toEqual([expect.stringContaining("Apply tag defaults")]);
  });

  it("disables every control while storage is blocked", () => {
    const { container } = drawAll(
      createPlugin({ isStorageWriteBlocked: true, isReadOnlyStorage: true }),
    );
    const live = Array.from(
      container.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
        "button, input, select",
      ),
    ).filter((el) => !el.disabled);
    expect(live.map((el) => el.outerHTML)).toEqual([]);
  });

  it("saves nothing from a page drawn before storage became blocked", async () => {
    const refresh = vi.fn();
    const plugin = createPlugin();
    const { container, drawn } = drawAll(plugin, refresh);
    plugin.isStorageWriteBlocked = true;

    const click = (el: Element | null | undefined) =>
      (el as HTMLElement | null)?.click();
    // Add tag
    const name = container.querySelector<HTMLInputElement>(
      ".rss-dashboard-tag-new-name-setting input[type='text']",
    )!;
    name.value = "gamma";
    name.dispatchEvent(new Event("input"));
    click(
      Array.from(
        drawn.get("Tags editor")!.settingEl.querySelectorAll("button"),
      ).find((button) => button.textContent === "Add tag"),
    );
    // Delete tag, Reset tag names, shape
    click(
      drawn
        .get("Tags editor")!
        .settingEl.querySelector('[aria-label="Delete tag"]'),
    );
    drawn
      .get("Reset tag names")!
      .settingEl.querySelectorAll("button")
      .forEach(click);
    click(
      drawn
        .get("Tag shape")!
        .settingEl.querySelector<HTMLElement>('[data-preset="rectangle"]'),
    );
    await settle();

    expect(plugin.saveSettings).not.toHaveBeenCalled();
    expect(plugin.settings.availableTags.map((tag) => tag.name)).toEqual([
      "alpha",
      "beta",
    ]);
    expect(plugin.settings.display.tagChipRadius).toBe(
      DEFAULT_SETTINGS.display.tagChipRadius,
    );
    expect(refresh.mock.calls.length).toBeGreaterThanOrEqual(4);
  });
});
