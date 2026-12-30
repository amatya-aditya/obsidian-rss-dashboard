/** The settings root: its pages, the storage recovery notice, and refreshes. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App, Setting } from "obsidian";
import type {
  SettingDefinitionGroup,
  SettingDefinitionItem,
  SettingDefinitionPage,
  SettingDefinitionRender,
} from "obsidian";
import RssDashboardPlugin from "../../../main";
import { RssDashboardSettingTab } from "../../../src/settings/settings-tab";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

type RenderGroup = Parameters<SettingDefinitionRender["render"]>[1];

function createTab(issues: string[] = []) {
  const app = App.createMock();
  const plugin = new RssDashboardPlugin(app, {
    id: "rss-dashboard",
    name: "RSS Dashboard",
    version: "1.0.0",
    dir: ".",
    author: "",
    description: "",
    minAppVersion: "1.13.4",
  });
  plugin.settings = structuredClone(DEFAULT_SETTINGS);
  const retry = vi.fn(async () => {});
  Object.defineProperties(plugin, {
    stagedArrivalRecoveryIssues: { get: () => issues },
    retryStagedStorageRecovery: { value: retry },
  });
  const tab = new RssDashboardSettingTab(app, plugin);
  tab.containerEl = document.body.appendChild(createDiv());
  return { tab, retry };
}

function isPage(item: SettingDefinitionItem): item is SettingDefinitionPage {
  return "type" in item && item.type === "page";
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
});

describe("settings root", () => {
  it("lists only native pages, with About last", () => {
    const definitions = createTab().tab.getSettingDefinitions();

    expect(definitions.every(isPage)).toBe(true);
    expect(definitions.filter(isPage).map((page) => page.name)).toEqual([
      "General",
      "Storage",
      "Display",
      "Sidebar",
      "Media",
      "Article saving",
      "Rules",
      "Highlights",
      "Import/Export",
      "Tags",
      "FreshRSS",
      "About",
    ]);
  });

  it("puts every row of every page in a group the tablet layout can find", () => {
    const pages = createTab().tab.getSettingDefinitions().filter(isPage);

    for (const page of pages) {
      expect(page.items?.length, page.name).toBeGreaterThan(0);
      for (const item of page.items ?? []) {
        expect((item as SettingDefinitionGroup).type, page.name).toBe("group");
        expect(
          (item as SettingDefinitionGroup).cls?.split(" "),
          page.name,
        ).toContain("rss-dashboard-settings-rows");
      }
    }
  });

  it("gives every page a decorative icon and no description text", () => {
    const pages = createTab().tab.getSettingDefinitions().filter(isPage);

    for (const page of pages) {
      const desc = page.desc as DocumentFragment;
      const icon = desc.querySelector(".rss-dashboard-settings-page-icon");
      expect(icon?.getAttribute("aria-hidden"), page.name).toBe("true");
      expect(icon?.querySelector("svg"), page.name).not.toBeNull();
      expect(desc.textContent, page.name).toBe("");
    }
  });

  it("shows the recovery notice above the pages only while there is a problem", () => {
    const { tab, retry } = createTab(["user-state.json is missing"]);
    const [notice, ...pages] = tab.getSettingDefinitions();

    expect(pages.every(isPage)).toBe(true);
    const [row] = (notice as SettingDefinitionGroup)
      .items as SettingDefinitionRender[];
    expect(row.searchable).toBe(false);

    const setting = new Setting(tab.containerEl);
    row.render(setting, {} as RenderGroup);
    expect(setting.settingEl.classList.contains("setting-item")).toBe(false);
    const status = setting.settingEl.querySelector('[role="alert"]');
    expect(status?.textContent).toContain("user-state.json is missing");
    // The notice's styles are scoped to this class.
    expect(status?.closest(".rss-dashboard-settings-surface")).not.toBeNull();
    status?.querySelector("button")?.click();
    expect(retry).toHaveBeenCalledOnce();
  });

  it("refreshes by redrawing the native definitions", () => {
    const { tab } = createTab();
    const update = vi.fn();
    tab.update = update;

    tab.refresh();

    expect(update).toHaveBeenCalledOnce();
    expect(tab.containerEl.childElementCount).toBe(0);
  });
});
