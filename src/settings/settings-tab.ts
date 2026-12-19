/**
 * RSS Dashboard Settings Tab — Orchestrator
 *
 * This file was refactored from a 3151-line monolith.
 * Each settings tab now lives in its own file under src/settings/tabs/.
 * Modal classes live in src/settings/modals/settings-modals.ts.
 *
 * This file is responsible ONLY for:
 *   1. Rendering the tab bar UI
 *   2. Delegating content rendering to the appropriate tab renderer
 *
 * Tab name constants / predicates are in ./tab-names.ts (zero Obsidian deps)
 * so tests can import them without pulling in PluginSettingTab.
 */
import { App, PluginSettingTab } from "obsidian";
import type { Setting, SettingDefinitionItem } from "obsidian";
import RssDashboardPlugin from "./../../main";
// Re-export pure helpers for backwards compatibility with any external imports.
export {
  SETTINGS_TAB_NAMES,
  isValidSettingsTab,
  getInitialTab,
} from "./tab-names";
export type { SettingsTabName } from "./tab-names";

// Tab renderer imports
import { renderGeneralSettingsTab } from "./tabs/general-settings-tab";
import { renderStorageSettingsTab } from "./tabs/storage-settings-tab";
import { renderDisplaySettingsTab } from "./tabs/display-settings-tab";
import { renderSidebarSettingsTab } from "./tabs/sidebar-settings-tab";
import { renderMediaSettingsTab } from "./tabs/media-settings-tab";
import { renderArticleSavingSettingsTab } from "./tabs/article-saving-settings-tab";
import { renderRulesSettingsTab } from "./tabs/rules-settings-tab";
import { renderHighlightsSettingsTab } from "./tabs/highlights-settings-tab";
import { renderImportExportSettingsTab } from "./tabs/import-export-settings-tab";
import { renderTagsSettingsTab } from "./tabs/tags-settings-tab";
import { renderStagedStorageRecoveryStatus } from "../components/staged-storage-recovery-status";
import { renderAboutTab } from "./tabs/about-settings-tab";
import {
  SETTINGS_TAB_NAMES,
  SettingsTabName,
  isValidSettingsTab,
  getInitialTab,
} from "./tab-names";
import {
  DISPLAY_SEARCH_KEYS,
  createDisplaySettingDefinitions,
  readDisplaySettingValue,
  writeDisplaySettingValue,
} from "./display-search-definitions";
import { createFreshRssSettingsPage } from "./freshrss-settings";

const PRESERVED_TABS = new Set<SettingsTabName>(["Storage", "Rules", "About"]);

function decorateResponsiveSettingRows(container: HTMLElement): void {
  container.querySelectorAll<HTMLElement>(".setting-item").forEach((item) => {
    const control = Array.from(item.children).find((child) =>
      child.classList.contains("setting-item-control"),
    );
    if (!control) return;

    const children = Array.from(control.children);
    const onlyChild = children.length === 1 ? children[0] : undefined;
    const checkboxOnly =
      onlyChild?.classList.contains("checkbox-container") ?? false;
    const buttonOnly = onlyChild?.matches("button") ?? false;
    const hasSelect = children.some((child) => child.matches("select"));

    item.classList.toggle("rss-dashboard-settings-checkbox-row", checkboxOnly);
    control.classList.toggle(
      "rss-dashboard-settings-checkbox-only",
      checkboxOnly,
    );
    item.classList.toggle("rss-dashboard-settings-select-row", hasSelect);
    item.classList.toggle("rss-dashboard-settings-button-row", buttonOnly);
    control.classList.toggle("rss-dashboard-settings-button-only", buttonOnly);
  });
}

// ── Main class ────────────────────────────────────────────────────────────────

export class RssDashboardSettingTab extends PluginSettingTab {
  plugin: RssDashboardPlugin;
  private currentTab: SettingsTabName = getInitialTab();
  private pendingSection: string | null = null;
  private displaySettingsCleanup: (() => void) | null = null;
  private legacySurfaceEl: HTMLElement | null = null;

  constructor(app: App, plugin: RssDashboardPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  /** Programmatically switch to a named tab and re-render. */
  public activateTab(tabName: string, sectionName?: string): void {
    if (isValidSettingsTab(tabName)) {
      this.currentTab = tabName;
      this.pendingSection = sectionName ?? null;
      this.refresh();
    }
  }

  /** Refresh the supported legacy settings renderer. */
  public refresh(): void {
    if (this.legacySurfaceEl) {
      this.renderLegacySurface(this.legacySurfaceEl);
      return;
    }
    this.containerEl.empty();
    this.renderLegacySurface(this.containerEl);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      ...createDisplaySettingDefinitions({
        plugin: this.plugin,
        renderLegacySettings: (setting) => this.mountLegacySettings(setting),
      }),
      createFreshRssSettingsPage(this.plugin),
    ];
  }

  getControlValue(key: string): unknown {
    return readDisplaySettingValue(this.plugin.settings, key);
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    if (this.plugin.isStagedArrivalReadOnly) return;
    writeDisplaySettingValue(this.plugin.settings, key, value);
    await this.plugin.saveSettings();
    if (key === DISPLAY_SEARCH_KEYS.showSummary) {
      await this.rerenderActiveDashboard();
    }
  }

  private async rerenderActiveDashboard(): Promise<void> {
    const view = await this.plugin.getActiveDashboardView();
    if (!view) return;
    await this.plugin.app.workspace.revealLeaf(view.leaf);
    view.render();
  }

  private mountLegacySettings(setting: Setting): () => void {
    setting.settingEl.empty();
    setting.settingEl.removeClass("setting-item");
    const surfaceEl = setting.settingEl.createDiv({
      cls: "rss-dashboard-settings-surface",
    });
    this.legacySurfaceEl = surfaceEl;
    this.renderLegacySurface(surfaceEl);
    return () => {
      if (this.legacySurfaceEl === surfaceEl) {
        this.legacySurfaceEl = null;
      }
      this.disposeLegacySurface();
    };
  }

  private disposeLegacySurface(): void {
    this.displaySettingsCleanup?.();
    this.displaySettingsCleanup = null;
  }

  hide(): void {
    this.disposeLegacySurface();
    this.legacySurfaceEl = null;
    super.hide();
  }

  private renderLegacySurface(surfaceEl: HTMLElement): void {
    this.disposeLegacySurface();
    surfaceEl.empty();

    // ── Tab bar ──────────────────────────────────────────────────────────────
    const tabBar = surfaceEl.createDiv({
      cls: "rss-dashboard-settings-tab-bar",
      attr: { role: "tablist" },
    });
    SETTINGS_TAB_NAMES.forEach((tab) => {
      const isCurrent = this.currentTab === tab;
      const tabBtn = tabBar.createEl("button", {
        text: tab,
        cls: "rss-dashboard-settings-tab-btn" + (isCurrent ? " active" : ""),
        attr: {
          role: "tab",
          "aria-selected": String(isCurrent),
        },
      });
      tabBtn.onclick = () => {
        this.currentTab = tab;
        this.renderLegacySurface(surfaceEl);
        // Rebuilding the strip detaches the focused button.
        surfaceEl
          .querySelector<HTMLButtonElement>(
            '.rss-dashboard-settings-tab-btn[aria-selected="true"]',
          )
          ?.focus();
      };
    });

    renderStagedStorageRecoveryStatus(surfaceEl, {
      issues: this.plugin.stagedArrivalRecoveryIssues,
      onRetry: () => void this.plugin.retryStagedStorageRecovery(),
    });

    // ── Tab content ──────────────────────────────────────────────────────────
    const tabContent = surfaceEl.createDiv(
      "rss-dashboard-settings-tab-content",
    );
    const isRecoveryReadOnly = Boolean(this.plugin.isStagedArrivalReadOnly);
    tabContent.inert = isRecoveryReadOnly;
    tabContent.setAttribute("aria-disabled", String(isRecoveryReadOnly));
    if (!PRESERVED_TABS.has(this.currentTab)) {
      tabContent.addClass("rss-dashboard-settings-reviewed");
    }

    /** Shorthand refresh callback passed to tab renderers that need it. */
    const onRefresh = () => this.renderLegacySurface(surfaceEl);

    // Listen for CustomEvents emitted by tab renderers that need a full refresh
    // (e.g. the General tab's CORS proxy toggle) without holding a class reference.
    tabContent.addEventListener("rss-settings-refresh", onRefresh);

    switch (this.currentTab) {
      case "General":
        this.displaySettingsCleanup =
          renderGeneralSettingsTab(tabContent, this.plugin) ?? null;
        this.pendingSection = null;
        break;
      case "Storage":
        renderStorageSettingsTab(tabContent, this.plugin);
        this.pendingSection = null;
        break;
      case "Display":
        this.displaySettingsCleanup = renderDisplaySettingsTab(
          tabContent,
          this.plugin,
          onRefresh,
          this.pendingSection ?? undefined,
          { omitPilotRows: true },
        );
        this.pendingSection = null;
        break;
      case "Sidebar":
        renderSidebarSettingsTab(
          tabContent,
          this.plugin,
          onRefresh,
          this.pendingSection ?? undefined,
        );
        this.pendingSection = null;
        break;
      case "Media":
        this.displaySettingsCleanup =
          renderMediaSettingsTab(tabContent, this.plugin) ?? null;
        this.pendingSection = null;
        break;
      case "Article saving":
        renderArticleSavingSettingsTab(tabContent, this.plugin, onRefresh);
        this.pendingSection = null;
        break;
      case "Rules":
        renderRulesSettingsTab(tabContent, this.plugin, onRefresh);
        this.pendingSection = null;
        break;
      case "Highlights":
        renderHighlightsSettingsTab(tabContent, this.plugin, onRefresh);
        this.pendingSection = null;
        break;
      case "Import/Export":
        renderImportExportSettingsTab(tabContent, this.plugin);
        this.pendingSection = null;
        break;
      case "Tags":
        renderTagsSettingsTab(tabContent, this.plugin, onRefresh);
        this.pendingSection = null;
        break;
      case "About":
        renderAboutTab(tabContent, this.plugin);
        this.pendingSection = null;
        break;
    }
    decorateResponsiveSettingRows(tabContent);
  }
}
