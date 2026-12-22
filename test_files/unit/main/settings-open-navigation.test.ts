import { beforeEach, describe, expect, it, vi } from "vitest";
import RssDashboardPlugin from "../../../main";
import { App, type PluginManifest } from "obsidian";
import { RssDashboardSettingTab } from "../../../src/settings/settings-tab";
import { NATIVE_PAGE_NAMES } from "../../../src/settings/tab-names";
import { DEFAULT_SETTINGS } from "../../../src/types/types";

interface TestApp extends App {
  setting: {
    open: () => void;
    openTabById: (id: string) => void;
  };
}

interface TestPlugin extends RssDashboardPlugin {
  settingTab: {
    activateTab: (tabId: string, section?: string) => void;
  } & NonNullable<RssDashboardPlugin["settingTab"]>;
}

function createManifest(): PluginManifest {
  return {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: "1.0.0",
    dir: ".",
  } as PluginManifest;
}

function createPluginWithSettingTab(
  extra: { navigateToSearchResult?: () => void } = {},
) {
  const app = (App as unknown as { createMock: () => TestApp }).createMock();
  const setting = { open: vi.fn(), openTabById: vi.fn(), ...extra };
  app.setting = setting;

  const plugin = new RssDashboardPlugin(app, createManifest());
  plugin.settings = structuredClone(DEFAULT_SETTINGS);
  plugin.settingTab = new RssDashboardSettingTab(app, plugin);
  return {
    plugin: plugin as RssDashboardPlugin & {
      settingTab: RssDashboardSettingTab;
    },
    setting,
  };
}

describe("openSettingsToTab()", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("opens the plugin settings and targets an optional section", async () => {
    const app = (App as unknown as { createMock: () => TestApp }).createMock();
    const setting = {
      open: vi.fn(),
      openTabById: vi.fn(),
    };
    app.setting = setting;

    const plugin = new RssDashboardPlugin(app, createManifest()) as TestPlugin;
    plugin.settingTab = {
      activateTab: vi.fn(),
    } as unknown as TestPlugin["settingTab"];

    await plugin.openSettingsToTab("Sidebar", "Icons");

    expect(setting.open).toHaveBeenCalledTimes(1);
    expect(setting.openTabById).toHaveBeenCalledWith("rss-dashboard");

    expect(plugin.settingTab.activateTab).toHaveBeenCalledWith(
      "Sidebar",
      "Icons",
    );
  });

  it.each(NATIVE_PAGE_NAMES)("opens the native %s page", async (name) => {
    const { plugin, setting } = createPluginWithSettingTab({
      navigateToSearchResult: vi.fn(),
    });

    await plugin.openSettingsToTab(name);

    expect(setting.openTabById).toHaveBeenCalledWith("rss-dashboard");
    expect(setting.navigateToSearchResult).toHaveBeenCalledWith({
      tab: plugin.settingTab,
      pagePath: [name],
    });
    expect(setting.navigateToSearchResult).toHaveBeenCalledAfter(
      setting.openTabById,
    );
  });

  it("opens the native Tags page from openTagsSettings", async () => {
    const { plugin, setting } = createPluginWithSettingTab({
      navigateToSearchResult: vi.fn(),
    });

    await plugin.openTagsSettings();

    expect(setting.navigateToSearchResult).toHaveBeenCalledWith({
      tab: plugin.settingTab,
      pagePath: ["Tags"],
    });
  });

  it("stays on the settings root when Obsidian cannot open a page", async () => {
    const { plugin, setting } = createPluginWithSettingTab();

    await plugin.openSettingsToTab("Highlights");

    expect(setting.openTabById).toHaveBeenCalledWith("rss-dashboard");
    expect(plugin.settingTab.containerEl.childElementCount).toBe(0);
  });

  it("lists every native page, keyed as Obsidian looks it up", () => {
    const { plugin } = createPluginWithSettingTab();

    const declared = plugin.settingTab
      .getSettingDefinitions()
      .map((item) => item as { type?: string; id?: string; name?: string })
      .filter((item) => item.type === "page")
      .map((page) => page.id ?? page.name)
      // FreshRSS has no command or button that opens it.
      .filter((key) => key !== "FreshRSS");

    expect(declared).toEqual([...NATIVE_PAGE_NAMES]);
  });
});
