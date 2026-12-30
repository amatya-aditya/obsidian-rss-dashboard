import { beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { Setting } from "obsidian";
import type { SettingDefinitionRender } from "obsidian";
import { createTagsSettingsPage } from "../../../src/settings/tags-search-definitions";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import type { RssDashboardSettings } from "../../../src/types/types";
import type RssDashboardPlugin from "../../../main";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

const AUTO_TAGGING = "Tag each new article with";

/** Group, name and the stored values the row edits. */
const INVENTORY: [string | undefined, string, string[]][] = [
  [undefined, "Your tags", ["availableTags"]],
  [AUTO_TAGGING, "Video articles", ["defaultVideoTags"]],
  [AUTO_TAGGING, "Mastodon", ["defaultMastodonTags"]],
  [AUTO_TAGGING, "YouTube", ["defaultYouTubeTags"]],
  [AUTO_TAGGING, "Podcasts", ["defaultPodcastTags"]],
  [AUTO_TAGGING, "RSS", ["defaultRssTags"]],
  [AUTO_TAGGING, "Smallweb", ["defaultSmallwebTags"]],
  ["Tag look", "Tag shape", ["tagChipRadius"]],
  ["Tag look", "Background", ["defaultTagColor"]],
  ["Tag look", "Text", ["defaultTagTextColor"]],
];

/** Stored under `media`, written only by Reset automatic tags; the tab never had a control. */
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
  });

  it("lists each preference once, in its group, with the tags first", () => {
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

  it("keeps the buttons that change many tags out of Settings search", () => {
    expect(
      rows(createPlugin())
        .filter(([, row]) => row.searchable === false)
        .map(([, row]) => row.name),
    ).toEqual(["Use this look on existing tags too", "Reset automatic tags"]);
  });

  it("finds rows by the words the older page used", () => {
    const aliases = new Map(
      rows(createPlugin()).map(([, row]) => [row.name, row.aliases]),
    );
    expect(aliases.get("Background")).toEqual(["color", "colour"]);
    expect(aliases.get("Your tags")).toContain("tags editor");
    expect(aliases.get("RSS")).toContain("auto tagging");
  });

  it("draws the shapes and the tags once when Obsidian renders a row again", () => {
    const plugin = createPlugin();
    const container = document.body.appendChild(createDiv());
    for (const name of ["Tag shape", "Your tags"]) {
      const row = rows(plugin).find(([, item]) => item.name === name)![1];
      const setting = new Setting(container).setName(name);
      const draw = () => {
        setting.controlEl.empty();
        row.render?.(
          setting,
          {} as Parameters<SettingDefinitionRender["render"]>[1],
        );
      };
      draw();
      draw();
    }
    expect(container.querySelectorAll(".rss-dashboard-tag-shape")).toHaveLength(
      1,
    );
    expect(
      container.querySelectorAll(".rss-dashboard-tag-list-item"),
    ).toHaveLength(2);
  });

  it("leaves every control enabled while storage is writable", () => {
    const { container } = drawAll(createPlugin());
    const disabled = Array.from(
      container.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
        "button, input",
      ),
    ).filter((el) => el.disabled);
    expect(disabled.map((el) => el.outerHTML)).toEqual([]);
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
    for (const [, setting] of drawn) {
      setting.settingEl.querySelectorAll("button").forEach(click);
    }
    click(container.querySelector<HTMLElement>('[data-preset="rectangle"]'));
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
    expect(document.querySelector(".rss-dashboard-tag-dialog")).toBeNull();
  });
});
