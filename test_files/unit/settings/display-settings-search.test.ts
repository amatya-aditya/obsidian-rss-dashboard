/**
 * Native Settings search pilot (#1982) — the agreed pilot contract.
 *
 * Covers the declarative tab shape (native Display page with the two pilot
 * rows plus a non-searchable legacy "All settings" block), the dotted-key
 * binding through the plugin settings store and Dashboard refresh, the shared
 * Article title size slider (percentage, reset), and the settings shortcut
 * routes landing on the legacy surface without losing the tab bar.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetObsidianVersion,
  __setObsidianVersion,
  Setting,
} from "obsidian";
import type {
  SettingDefinitionGroup,
  SettingDefinitionItem,
  SettingDefinitionPage,
  SettingDefinitionRender,
} from "obsidian";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import type RssDashboardPlugin from "../../../main";
import { RssDashboardSettingTab } from "../../../src/settings/settings-tab";
import { ProxyCheckStore } from "../../../src/utils/proxy-check";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

type RenderGroup = Parameters<SettingDefinitionRender["render"]>[1];

const DISPLAY_SEARCH_INVENTORY = [
  { name: "Show summary", key: "display.showSummary" },
  { name: "Article title size", key: "display.articleTitleScale" },
] as const;

function cloneSettings(): typeof DEFAULT_SETTINGS {
  return JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as typeof DEFAULT_SETTINGS;
}

function flushPromises(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createPlugin(display: Record<string, unknown> = {}) {
  const view = { leaf: {}, render: vi.fn() };
  const settings = cloneSettings();
  Object.assign(settings.display, display);
  const revealLeaf = vi.fn(async () => {});
  const plugin = {
    app: { workspace: { revealLeaf } },
    settings,
    saveSettings: vi.fn(async () => {}),
    notifyFiltersUpdated: vi.fn(),
    getImageCacheSizeBytes: vi.fn(() => 0),
    getActiveDashboardView: vi.fn(async () => view),
    getActiveReaderView: vi.fn(async () => null),
    setImageCachingEnabled: vi.fn(async () => {}),
    setImageCacheLimit: vi.fn(async () => {}),
    clearImageCache: vi.fn(async () => ({ cleared: 0, failed: 0 })),
    proxyCheckStore: new ProxyCheckStore(),
    importPortableDataBundleFromFile: vi.fn(async () => {}),
    exportPortableDataBundle: vi.fn(async () => {}),
    applyFeedLimitsToAllFeeds: vi.fn(async () => {}),
    refreshFeeds: vi.fn(async () => {}),
    settingTab: null,
  };
  const tab = new RssDashboardSettingTab(
    { workspace: { revealLeaf } } as unknown as ConstructorParameters<
      typeof RssDashboardSettingTab
    >[0],
    plugin as unknown as RssDashboardPlugin,
  );
  tab.containerEl = document.body.appendChild(createDiv());
  return {
    tab,
    plugin: plugin as unknown as RssDashboardPlugin,
    raw: plugin,
    view,
  };
}

function displayPage(
  definitions: SettingDefinitionItem[],
): SettingDefinitionPage {
  const page = definitions.find(
    (item): item is SettingDefinitionPage =>
      "type" in item && item.type === "page" && item.name === "Display",
  );
  if (!page) throw new Error("Missing Display page definition");
  return page;
}

function allSettingsGroup(
  definitions: SettingDefinitionItem[],
): SettingDefinitionGroup {
  const group = definitions.find(
    (item): item is SettingDefinitionGroup =>
      "type" in item &&
      item.type === "group" &&
      item.heading === "All settings",
  );
  if (!group) throw new Error("Missing All settings group");
  return group;
}

function pageGroup(page: SettingDefinitionPage): SettingDefinitionGroup {
  const group = (page.items ?? []).find(
    (item): item is SettingDefinitionGroup =>
      "type" in item && item.type === "group" && item.heading === "Dashboard",
  );
  if (!group) throw new Error("Missing Dashboard group");
  return group;
}

function pilotRows(page: SettingDefinitionPage): SettingDefinitionItem[] {
  return pageGroup(page).items ?? [];
}

function renderDefinition(
  definition: SettingDefinitionRender,
  hostEl: HTMLElement,
): { settingEl: HTMLElement; cleanup: void | (() => void) } {
  const setting = new Setting(hostEl);
  const cleanup = definition.render(setting, {} as RenderGroup);
  return { settingEl: setting.settingEl, cleanup };
}

function settingNames(containerEl: HTMLElement): string[] {
  return Array.from(
    containerEl.querySelectorAll(".setting-item-name"),
    (el) => el.textContent ?? "",
  );
}

function tabButton(surface: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(
    surface.querySelectorAll<HTMLButtonElement>(
      ".rss-dashboard-settings-tab-btn",
    ),
  ).find((candidate) => candidate.textContent === label);
  if (!button) throw new Error(`Missing settings tab button: ${label}`);
  return button;
}

function selectedTabLabel(surface: HTMLElement): string | null {
  const selected = surface.querySelector<HTMLButtonElement>(
    '.rss-dashboard-settings-tab-btn[aria-selected="true"]',
  );
  return selected?.textContent ?? null;
}

function legacySurface(settingEl: HTMLElement): HTMLElement {
  const surface = settingEl.querySelector<HTMLElement>(
    ".rss-dashboard-settings-surface",
  );
  if (!surface) throw new Error("Missing legacy settings surface");
  return surface;
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
  __setObsidianVersion("1.13.4");
});

afterEach(() => {
  __resetObsidianVersion();
  document.body.empty();
});

describe("pilot settings definitions", () => {
  it("declares the native Display page with the two pilot rows under a Dashboard group", () => {
    const { tab } = createPlugin();
    const definitions = tab.getSettingDefinitions();
    const page = displayPage(definitions);
    const rows = pilotRows(page);

    expect(rows).toHaveLength(2);
    expect(rows.map((row) => ("name" in row ? row.name : undefined))).toEqual(
      DISPLAY_SEARCH_INVENTORY.map((entry) => entry.name),
    );

    const [toggleRow, sliderRow] = rows as [
      SettingDefinitionItem & {
        name: string;
        desc?: string;
        control?: { type: string; key: string };
        aliases?: string[];
      },
      SettingDefinitionRender,
    ];

    expect(toggleRow.name).toBe(DISPLAY_SEARCH_INVENTORY[0].name);
    expect(toggleRow.desc).toBe(
      "Display the content summary in card view and feed view",
    );
    expect(toggleRow.control).toEqual({
      type: "toggle",
      key: DISPLAY_SEARCH_INVENTORY[0].key,
    });
    expect(toggleRow.aliases).toBeUndefined();

    expect(sliderRow.name).toBe(DISPLAY_SEARCH_INVENTORY[1].name);
    expect(sliderRow.desc).toBe(
      "Scale the title text in the dashboard article list (card, list, and feed views)",
    );
    expect(typeof sliderRow.render).toBe("function");
    expect(sliderRow.aliases).toBeUndefined();
  });

  it("keeps the remaining settings in one non-searchable All settings block", () => {
    const { tab } = createPlugin();
    const definitions = tab.getSettingDefinitions();
    const group = allSettingsGroup(definitions);
    const items = group.items ?? [];

    expect(items).toHaveLength(1);
    const legacyRow = items[0] as SettingDefinitionRender;
    expect(legacyRow.name).toBe("All settings");
    expect(legacyRow.searchable).toBe(false);
    expect(typeof legacyRow.render).toBe("function");
  });
});

describe("pilot store binding", () => {
  it("reads and writes display.showSummary through the plugin settings store and refreshes the Dashboard", async () => {
    const { tab, raw, view } = createPlugin({ showSummary: false });

    expect(tab.getControlValue("display.showSummary")).toBe(false);

    await tab.setControlValue("display.showSummary", true);

    expect(raw.settings.display.showSummary).toBe(true);
    expect(raw.saveSettings).toHaveBeenCalled();
    expect(raw.app.workspace.revealLeaf).toHaveBeenCalledWith(view.leaf);
    expect(view.render).toHaveBeenCalled();
  });

  it("falls back to the default when the stored value is absent", () => {
    const { tab, raw } = createPlugin();
    delete (raw.settings.display as { showSummary?: boolean }).showSummary;

    expect(tab.getControlValue("display.showSummary")).toBe(
      DEFAULT_SETTINGS.display.showSummary,
    );
  });

  it("writes Article title size through the same store path", async () => {
    const { tab, raw } = createPlugin();

    await tab.setControlValue("display.articleTitleScale", 135);

    expect(raw.settings.display.articleTitleScale).toBe(135);
    expect(raw.saveSettings).toHaveBeenCalled();
  });
});

describe("pilot Article title size slider row", () => {
  it("keeps the percentage display and reset button, and applies through the existing Dashboard refresh", async () => {
    const { tab, raw, view } = createPlugin();
    const definitions = tab.getSettingDefinitions();
    const sliderRow = pilotRows(
      displayPage(definitions),
    )[1] as SettingDefinitionRender;
    const hostEl = document.body.appendChild(createDiv());

    renderDefinition(sliderRow, hostEl);

    const range = hostEl.querySelector<HTMLInputElement>(
      'input[type="range"]',
    ) as HTMLInputElement;
    expect(range.min).toBe("50");
    expect(range.max).toBe("200");
    expect(range.step).toBe("5");
    expect(range.value).toBe("100");
    expect(hostEl.querySelector(".slider-value")?.textContent).toBe("100%");

    const reset = hostEl.querySelector<HTMLButtonElement>(
      'button[aria-label^="Reset "]',
    ) as HTMLButtonElement;
    expect(reset.disabled).toBe(true);

    range.value = "150";
    range.dispatchEvent(new Event("input", { bubbles: true }));
    await flushPromises();

    expect(raw.settings.display.articleTitleScale).toBe(150);
    expect(raw.saveSettings).toHaveBeenCalled();
    expect(raw.app.workspace.revealLeaf).toHaveBeenCalledWith(view.leaf);
    expect(view.render).toHaveBeenCalled();
    expect(hostEl.querySelector(".slider-value")?.textContent).toBe("150%");
    expect(reset.disabled).toBe(false);

    reset.click();
    await flushPromises();

    expect(raw.settings.display.articleTitleScale).toBe(
      DEFAULT_SETTINGS.display.articleTitleScale,
    );
    expect(range.valueAsNumber).toBe(
      DEFAULT_SETTINGS.display.articleTitleScale,
    );
    expect(reset.disabled).toBe(true);
  });
});

describe("pilot legacy All settings block", () => {
  it("mounts the legacy surface without host row chrome and without the two pilot rows", () => {
    const { tab } = createPlugin();
    const group = allSettingsGroup(tab.getSettingDefinitions());
    const legacyRow = (group.items ?? [])[0] as SettingDefinitionRender;
    const hostEl = document.body.appendChild(createDiv());
    const { settingEl } = renderDefinition(legacyRow, hostEl);

    expect(settingEl.classList.contains("setting-item")).toBe(false);
    const surface = legacySurface(settingEl);
    expect(
      surface.querySelectorAll(".rss-dashboard-settings-tab-btn"),
    ).toHaveLength(11);

    tabButton(surface, "Display").click();
    const content = surface.querySelector<HTMLElement>(
      ".rss-dashboard-settings-tab-content",
    );
    if (!content) throw new Error("Missing legacy settings content");

    const names = settingNames(content);
    expect(names).toContain("Cards per row");
    expect(names).not.toContain("Show summary");
    expect(names).not.toContain("Article title size");
  });

  it("lands an existing shortcut on Display → Reader without rebuilding the tab bar", () => {
    const { tab } = createPlugin();
    const group = allSettingsGroup(tab.getSettingDefinitions());
    const legacyRow = (group.items ?? [])[0] as SettingDefinitionRender;
    const hostEl = document.body.appendChild(createDiv());
    const { settingEl } = renderDefinition(legacyRow, hostEl);
    const surface = legacySurface(settingEl);

    tab.activateTab("Display", "Reader");

    expect(selectedTabLabel(surface)).toBe("Display");
    expect(
      surface.querySelector('[data-rss-settings-section="reader"]'),
    ).toBeTruthy();
    expect(
      surface.querySelectorAll(".rss-dashboard-settings-tab-btn"),
    ).toHaveLength(11);
    expect(settingNames(surface)).not.toContain("Show summary");
    expect(settingNames(surface)).not.toContain("Article title size");
  });

  it("shows externally updated settings after refreshing the mounted legacy surface", () => {
    const { tab, raw } = createPlugin();
    const group = allSettingsGroup(tab.getSettingDefinitions());
    const legacyRow = (group.items ?? [])[0] as SettingDefinitionRender;
    const hostEl = document.body.appendChild(createDiv());
    const { settingEl } = renderDefinition(legacyRow, hostEl);
    const surface = legacySurface(settingEl);
    tabButton(surface, "Sidebar").click();

    const getHideIconToggle = (): HTMLElement | null => {
      const sidebarContent = surface.querySelector<HTMLElement>(
        ".rss-dashboard-settings-tab-content",
      );
      const row = Array.from(
        sidebarContent?.querySelectorAll<HTMLElement>(".setting-item") ?? [],
      ).find(
        (candidate) =>
          candidate.querySelector(".setting-item-name")?.textContent ===
          "Hide default RSS icon",
      );
      return row?.querySelector<HTMLElement>(".checkbox-container") ?? null;
    };

    expect(getHideIconToggle()?.classList.contains("is-enabled")).toBe(false);
    raw.settings.display.hideDefaultRssIcon = true;
    tab.refresh();

    expect(getHideIconToggle()?.classList.contains("is-enabled")).toBe(true);
    expect(legacySurface(settingEl)).toBe(surface);
  });
});
