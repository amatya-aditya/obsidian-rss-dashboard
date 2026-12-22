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
import { createTagsSettingsPage } from "./tags-search-definitions";
import { renderStagedStorageRecoveryStatus } from "../components/staged-storage-recovery-status";
import { renderAboutTab } from "./tabs/about-settings-tab";
import {
  SETTINGS_TAB_NAMES,
  SettingsTabName,
  isValidSettingsTab,
  getInitialTab,
  isNativeSettingsPage,
  type NativePageName,
} from "./tab-names";
import { getSettingManager } from "../utils/settings-manager";
import {
  createDisplaySettingDefinitions,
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
];

const PRESERVED_TABS = new Set<SettingsTabName>(["About"]);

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

  /**
   * Programmatically switch to a named tab and re-render, or open the native
   * page of that name.
   */
  public activateTab(tabName: string, sectionName?: string): void {
    if (isNativeSettingsPage(tabName)) {
      this.openNativePage(tabName);
      return;
    }
    if (isValidSettingsTab(tabName)) {
      this.currentTab = tabName;
      this.pendingSection = sectionName ?? null;
      this.showLegacySettings();
    }
  }

  /**
   * Obsidian has no public way to open a plugin's settings page. Without the
   * internal method, the settings root that is already open lists the pages.
   */
  private openNativePage(name: NativePageName): void {
    getSettingManager(this.app)?.navigateToSearchResult?.({
      tab: this,
      pagePath: [name],
    });
  }

  /** Redraw what is on screen after settings or storage state change. */
  public refresh(): void {
    // No legacy surface means a native page may be open: redraw its
    // definitions rather than painting the legacy view over it.
    if (!this.legacySurfaceEl && typeof this.update === "function") {
      this.redrawDefinitions();
      return;
    }
    this.showLegacySettings();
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

  private showLegacySettings(): void {
    if (this.legacySurfaceEl) {
      this.renderLegacySurface(this.legacySurfaceEl);
      return;
    }
    this.containerEl.empty();
    this.renderLegacySurface(this.containerEl);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const [display, legacy] = createDisplaySettingDefinitions({
      plugin: this.plugin,
      refresh: () => this.update?.(),
      renderLegacySettings: (setting) => this.mountLegacySettings(setting),
    });
    return [
      display,
      createSidebarSettingsPage(this.plugin, () => this.redrawDefinitions()),
      createMediaSettingsPage(this.plugin),
      createArticleSavingSettingsPage(this.plugin, () =>
        this.redrawDefinitions(),
      ),
      createHighlightsSettingsPage(this.plugin, () => this.redrawDefinitions()),
      createRulesSettingsPage(this.plugin),
      createTagsSettingsPage(this.plugin, () => this.redrawDefinitions()),
      createStorageSettingsPage(this.plugin, () => this.redrawDefinitions()),
      createImportExportSettingsPage(this.plugin),
      legacy,
      createFreshRssSettingsPage(this.plugin),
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
        this.pendingSection = null;
        break;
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
