/**
 * RSS Dashboard settings root: declares the native pages in order, routes their
 * control values to the store that owns each key, and redraws them.
 */
import { App, PluginSettingTab } from "obsidian";
import type { SettingDefinitionItem } from "obsidian";
import RssDashboardPlugin from "./../../main";
import { createTagsSettingsPage } from "./tags-search-definitions";
import { createAboutSettingsPage } from "./about-search-definitions";
import { createRecoveryNotice } from "./recovery-notice-definition";
import type { NativePageName } from "./tab-names";
import { withPageIcon } from "./page-icons";
import { withRowMarkers } from "./page-row-marker";
import { getSettingManager } from "../utils/settings-manager";
import {
  createDisplaySettingsPage,
  readDisplaySettingValue,
  writeDisplaySettingValue,
} from "./display-search-definitions";
import {
  createMediaSettingsPage,
  isMediaSettingKey,
  readMediaSettingValue,
  writeMediaSettingValue,
} from "./media-search-definitions";
import {
  createArticleSavingSettingsPage,
  isArticleSavingSettingKey,
  readArticleSavingSettingValue,
  writeArticleSavingSettingValue,
} from "./article-saving-search-definitions";
import { createFreshRssSettingsPage } from "./freshrss-settings";
import {
  createHighlightsSettingsPage,
  isHighlightsSettingKey,
  readHighlightsSettingValue,
  writeHighlightsSettingValue,
} from "./highlights-search-definitions";
import { createRulesSettingsPage } from "./rules-search-definitions";
import {
  createSidebarSettingsPage,
  isSidebarSettingKey,
  readSidebarSettingValue,
  writeSidebarSettingValue,
} from "./sidebar-search-definitions";
import {
  createImportExportSettingsPage,
  isImportExportSettingKey,
  readImportExportSettingValue,
  writeImportExportSettingValue,
} from "./import-export-search-definitions";
import { createStorageSettingsPage } from "./storage-search-definitions";
import {
  createGeneralSettingsPage,
  isGeneralSettingKey,
  readGeneralSettingValue,
  writeGeneralSettingValue,
} from "./general-search-definitions";

/** Native pages that own their keys by prefix; Display takes the rest. */
const NATIVE_STORES = [
  {
    owns: isMediaSettingKey,
    read: readMediaSettingValue,
    write: writeMediaSettingValue,
  },
  {
    owns: isArticleSavingSettingKey,
    read: readArticleSavingSettingValue,
    write: writeArticleSavingSettingValue,
  },
  {
    owns: isHighlightsSettingKey,
    read: readHighlightsSettingValue,
    write: writeHighlightsSettingValue,
  },
  {
    owns: isSidebarSettingKey,
    read: readSidebarSettingValue,
    write: writeSidebarSettingValue,
  },
  {
    owns: isImportExportSettingKey,
    read: readImportExportSettingValue,
    write: writeImportExportSettingValue,
  },
  {
    owns: isGeneralSettingKey,
    read: readGeneralSettingValue,
    write: writeGeneralSettingValue,
  },
];

// ── Main class ────────────────────────────────────────────────────────────────

export class RssDashboardSettingTab extends PluginSettingTab {
  plugin: RssDashboardPlugin;
  constructor(app: App, plugin: RssDashboardPlugin) {
    super(app, plugin);
    this.plugin = plugin;
    this.containerEl.addClass("rss-dashboard-settings-root");
  }

  /**
   * Obsidian has no public way to open a plugin's settings page. Without the
   * internal method, the settings root that is already open lists the pages.
   */
  public openNativePage(name: NativePageName): void {
    getSettingManager(this.app)?.navigateToSearchResult?.({
      tab: this,
      pagePath: [name],
    });
  }

  /** Redraw what is on screen after settings or storage state change. */
  public refresh(): void {
    this.redrawDefinitions();
  }

  /**
   * Obsidian's update() leaves a row alone while its control has focus, so it
   * would keep showing the old value. Release the control around the redraw.
   */
  private redrawDefinitions(): void {
    const active = this.containerEl.ownerDocument
      .activeElement as HTMLElement | null;
    const row = active?.matches(
      '.checkbox-container, input[type="checkbox"], select',
    )
      ? active.closest(".setting-item")
      : null;
    if (row) active?.blur();
    this.update?.();
    row?.querySelector<HTMLElement>(".checkbox-container, select")?.focus();
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    // The pages count, export and change articles, so they wait for the load,
    // which redraws this tab when it ends (#2093).
    if (this.plugin.areArticlesLoading) {
      return [
        {
          type: "group",
          items: [
            {
              name: "Loading articles…",
              desc: "The settings appear when your feeds are loaded.",
              searchable: false,
            },
          ],
        },
      ];
    }
    const pages = [
      createGeneralSettingsPage(this.plugin, () => this.redrawDefinitions()),
      createStorageSettingsPage(this.plugin, () => this.redrawDefinitions()),
      createDisplaySettingsPage(this.plugin, () => this.update?.()),
      createSidebarSettingsPage(this.plugin, () => this.redrawDefinitions()),
      createMediaSettingsPage(this.plugin),
      createArticleSavingSettingsPage(this.plugin, () =>
        this.redrawDefinitions(),
      ),
      createRulesSettingsPage(this.plugin),
      createHighlightsSettingsPage(this.plugin, () => this.redrawDefinitions()),
      createImportExportSettingsPage(this.plugin),
      createTagsSettingsPage(this.plugin, () => this.redrawDefinitions()),
      createFreshRssSettingsPage(this.plugin),
      createAboutSettingsPage(this.plugin),
    ];
    return [
      ...createRecoveryNotice(this.plugin),
      ...pages.map(withRowMarkers).map(withPageIcon),
    ];
  }

  getControlValue(key: string): unknown {
    const store = NATIVE_STORES.find((candidate) => candidate.owns(key));
    return store
      ? store.read(this.plugin, key)
      : readDisplaySettingValue(this.plugin, key);
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    // Rebuilds the definitions so dependent rows pick up their new state.
    const store = NATIVE_STORES.find((candidate) => candidate.owns(key));
    const redraws = store
      ? await store.write(this.plugin, key, value)
      : await writeDisplaySettingValue(this.plugin, key, value);
    // A refused write leaves the control showing the new value until redrawn.
    if (redraws || this.plugin.isStorageWriteBlocked) this.redrawDefinitions();
  }
}
