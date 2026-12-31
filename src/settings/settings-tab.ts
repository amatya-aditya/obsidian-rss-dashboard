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
import { renderAboutTab } from "./tabs/about-settings-tab";
import {
  SETTINGS_TAB_NAMES,
  SettingsTabName,
  isValidSettingsTab,
  getInitialTab,
} from "./tab-names";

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

  constructor(app: App, plugin: RssDashboardPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  /** Programmatically switch to a named tab and re-render. */
  public activateTab(tabName: string, sectionName?: string): void {
    if (isValidSettingsTab(tabName)) {
      this.currentTab = tabName;
      this.pendingSection = sectionName ?? null;
      this.display();
    }
  }

  /** Refresh the supported legacy settings renderer. */
  public refresh(): void {
    this.display();
  }

  display(): void {
    this.displaySettingsCleanup?.();
    this.displaySettingsCleanup = null;
    const { containerEl } = this;
    containerEl.empty();

    // ── Tab bar ──────────────────────────────────────────────────────────────
    const tabBar = containerEl.createDiv({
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
        this.display();
        // display() rebuilds the strip, detaching the focused button.
        this.containerEl
          .querySelector<HTMLButtonElement>(
            '.rss-dashboard-settings-tab-btn[aria-selected="true"]',
          )
          ?.focus();
      };
    });

    // ── Tab content ──────────────────────────────────────────────────────────
    const tabContent = containerEl.createDiv(
      "rss-dashboard-settings-tab-content",
    );
    if (!PRESERVED_TABS.has(this.currentTab)) {
      tabContent.addClass("rss-dashboard-settings-reviewed");
    }

    /** Shorthand refresh callback passed to tab renderers that need it. */
    const onRefresh = () => this.display();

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
