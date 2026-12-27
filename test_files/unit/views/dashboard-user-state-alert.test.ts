import { describe, it, expect, vi, beforeEach } from "vitest";
import { App } from "obsidian";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import {
  DEFAULT_SETTINGS,
  type RssDashboardSettings,
} from "../../../src/types/types";
// Static import: vi.mock calls are hoisted above it, and loading the view's
// large module graph here keeps it out of the first test's 5 s timeout.
import { RssDashboardView } from "../../../src/views/dashboard-view";
import { renderSettingsLoadFailedBanner } from "../../../src/components/settings-load-failed-banner";

vi.mock("../../../src/utils/platform-utils", () => ({
  robustFetch: vi.fn(),
  ensureUtf8Meta: (html: string) => html,
  shouldUseMobileSidebarLayout: () => false,
}));

vi.mock("../../../src/components/sidebar", () => ({
  Sidebar: class SidebarMock {
    constructor(..._args: unknown[]) {}
    render(): void {}
    clearFolderPathCache(): void {}
    destroy(): void {}
  },
}));

vi.mock("../../../src/modals/feed-manager-modal", () => ({
  FeedManagerModal: class FeedManagerModalMock {
    constructor(..._args: unknown[]) {}
    open(): void {}
  },
}));

vi.mock("../../../src/modals/mobile-navigation-modal", () => ({
  MobileNavigationModal: class MobileNavigationModalMock {
    constructor(..._args: unknown[]) {}
    open(): void {}
    close(): void {}
  },
}));

vi.mock("../../../src/views/reader-view", () => ({
  ReaderView: class ReaderViewMock {},
  RSS_READER_VIEW_TYPE: "rss-reader-view",
}));

vi.mock("../../../src/services/article-saver", () => ({
  ArticleSaver: class ArticleSaverMock {
    constructor(..._args: unknown[]) {}
  },
}));

function cloneSettings(): RssDashboardSettings {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as RssDashboardSettings;
}

interface ViewWithSubheader {
  renderDataAlerts(container: HTMLElement): void;
  renderDashboardStatusBar(articles: HTMLElement, matches?: number): void;
}

async function renderSubheader(options: {
  userStateUnreadable: boolean;
  storageFolder?: string;
  shardFolderHiddenFromSync?: boolean;
  showFilterStatusBar?: boolean;
}): Promise<HTMLElement> {
  const settings = cloneSettings();
  if (options.showFilterStatusBar !== undefined) {
    settings.display.showFilterStatusBar = options.showFilterStatusBar;
  }
  if (options.storageFolder !== undefined) {
    settings.storageFolder = options.storageFolder;
  }
  const plugin = {
    settings,
    manifest: { id: "rss-dashboard", dir: ".obsidian/plugins/rss-dashboard" },
    saveSettings: vi.fn(async () => {}),
    isUserStateUnreadable: options.userStateUnreadable,
    isShardFolderHiddenFromSync: options.shardFolderHiddenFromSync ?? false,
  };
  const leaf = {
    app: new App(),
  } as unknown as import("obsidian").WorkspaceLeaf;
  const view = new RssDashboardView(
    leaf,
    plugin as never,
  ) as unknown as ViewWithSubheader;

  const container = document.body.createDiv();
  view.renderDataAlerts(container);
  view.renderDashboardStatusBar(
    container.createDiv({ cls: "rss-dashboard-articles" }),
  );
  return container;
}

describe("Dashboard unreadable user-state alert", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
  });

  it("shows a persistent alert naming the file and what is not being saved", async () => {
    const container = await renderSubheader({ userStateUnreadable: true });

    const alert = container.querySelector<HTMLElement>(
      ".rss-dashboard-user-state-alert",
    );
    expect(alert).not.toBeNull();
    expect(alert?.getAttribute("role")).toBe("alert");
    expect(alert?.textContent).toContain("user-state.json");
    expect(alert?.textContent).toContain("not being saved");
  });

  it("keeps the alert above the title, so neither status bar mode nor scrolling hides it", async () => {
    const container = await renderSubheader({ userStateUnreadable: true });

    const alert = container.querySelector(".rss-dashboard-user-state-alert");
    expect(alert?.closest(".rss-dashboard-articles")).toBeNull();
  });

  it("still shows the alert when the user has turned the filter status bar off", async () => {
    const container = await renderSubheader({
      userStateUnreadable: true,
      showFilterStatusBar: false,
    });

    expect(
      container.querySelector(".rss-dashboard-user-state-alert"),
    ).not.toBeNull();
    expect(container.querySelector(".rss-dashboard-status-bar")).toBeNull();
  });

  it("shows no alert when user-state.json is healthy", async () => {
    const container = await renderSubheader({ userStateUnreadable: false });

    expect(
      container.querySelector(".rss-dashboard-user-state-alert"),
    ).toBeNull();
    expect(container.querySelector(".rss-dashboard-status-bar")).not.toBeNull();
  });

  it("renders nothing when healthy and the filter status bar is turned off", async () => {
    const container = await renderSubheader({
      userStateUnreadable: false,
      showFilterStatusBar: false,
    });

    expect(
      container.querySelector(
        ".rss-dashboard-data-alerts, .rss-dashboard-status-bar",
      ),
    ).toBeNull();
  });
});

describe("Dashboard hidden storage folder alert", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
  });

  it("explains that the hidden storage folder is not synced and warns against repairing on this device", async () => {
    const container = await renderSubheader({
      userStateUnreadable: false,
      shardFolderHiddenFromSync: true,
    });

    const alert = container.querySelector<HTMLElement>(
      ".rss-dashboard-hidden-storage-alert",
    );
    expect(alert?.getAttribute("role")).toBe("alert");
    expect(alert?.textContent).toContain(DEFAULT_SETTINGS.storageFolder);
    expect(alert?.textContent).toContain("Repair");
    expect(alert?.textContent).toContain(
      "renamed or moved the folder yourself",
    );
    expect(alert?.closest(".rss-dashboard-articles")).toBeNull();
  });

  it("names the plugin folder and the move to a visible folder, and does not offer Repair", async () => {
    const container = await renderSubheader({
      userStateUnreadable: false,
      shardFolderHiddenFromSync: true,
      storageFolder: ".obsidian/plugins/rss-dashboard/data/feeds",
    });

    const text = container.querySelector(
      ".rss-dashboard-hidden-storage-alert",
    )?.textContent;
    expect(text).toContain("plugin folder");
    expect(text).toContain(".obsidian/plugins/rss-dashboard/data/feeds");
    expect(text).toContain("visible vault folder");
    expect(text).toContain("Do not run Repair here");
    expect(text).not.toContain("renamed or moved the folder yourself");
  });

  it("keeps the hidden-folder text for a vault folder that merely contains plugins/rss-dashboard", async () => {
    const container = await renderSubheader({
      userStateUnreadable: false,
      shardFolderHiddenFromSync: true,
      storageFolder: ".notes/archive/plugins/rss-dashboard/feeds",
    });

    expect(
      container.querySelector(".rss-dashboard-hidden-storage-alert")
        ?.textContent,
    ).toContain("hidden folder");
  });

  it("still shows the alert when the user has turned the filter status bar off", async () => {
    const container = await renderSubheader({
      userStateUnreadable: false,
      shardFolderHiddenFromSync: true,
      showFilterStatusBar: false,
    });

    expect(
      container.querySelector(".rss-dashboard-hidden-storage-alert"),
    ).not.toBeNull();
  });

  it("shows no alert when the storage folder's shards loaded", async () => {
    const container = await renderSubheader({ userStateUnreadable: false });

    expect(
      container.querySelector(".rss-dashboard-hidden-storage-alert"),
    ).toBeNull();
  });
});

describe("Dashboard failed settings load alert (#2042)", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
  });

  function render(
    issue: Parameters<typeof renderSettingsLoadFailedBanner>[1]["issue"],
    moreSpecificAlertShown = false,
  ): HTMLElement | null {
    return renderSettingsLoadFailedBanner(document.body.createDiv(), {
      issue,
      moreSpecificAlertShown,
    });
  }

  it("renders nothing when settings loaded", () => {
    expect(render(null)).toBeNull();
  });

  it("tells the user to wait for sync when the file is absent, naming the folder", () => {
    const alert = render({ reason: "absent", folder: "Synced/RSS" });

    expect(alert?.getAttribute("role")).toBe("alert");
    expect(alert?.textContent).toContain("Synced/RSS");
    expect(alert?.textContent).toContain("wait");
    expect(alert?.textContent).toContain("Nothing is being saved");
  });

  it("tells the user to check the folder or restore a backup when the file is unreadable", () => {
    const alert = render({ reason: "unreadable", folder: "Synced/RSS" });

    expect(alert?.textContent).toContain("Synced/RSS");
    expect(alert?.textContent).toContain("restore a backup");
    expect(alert?.textContent).toContain("Nothing is being saved");
  });

  it("points a load that threw to the storage settings without naming a folder", () => {
    const alert = render({ reason: "error" });

    expect(alert?.textContent).toContain("Settings > Storage");
    expect(alert?.textContent).toContain("restore a backup");
  });

  it("never suggests Repair", () => {
    for (const issue of [
      { reason: "absent", folder: "A" },
      { reason: "unreadable", folder: "A" },
      { reason: "error" },
    ] as const) {
      expect(render(issue)?.textContent ?? "").not.toMatch(/repair/i);
    }
  });

  it("yields to a more specific alert instead of doubling it", () => {
    expect(render({ reason: "absent", folder: "A" }, true)).toBeNull();
  });

  describe("as the dashboard renders it", () => {
    interface ViewWithAlert {
      renderSettingsLoadFailedAlert(container: HTMLElement): void;
    }

    function renderInView(flags: {
      isPluginFolderDataMissing?: boolean;
      isUserStateUnreadable?: boolean;
      isShardFolderHiddenFromSync?: boolean;
      showFilterStatusBar?: boolean;
    }): HTMLElement {
      const settings = cloneSettings();
      settings.display.showFilterStatusBar = flags.showFilterStatusBar ?? true;
      const plugin = {
        settings,
        settingsLoadIssue: { reason: "unreadable", folder: "Synced/RSS" },
        isPluginFolderDataMissing: flags.isPluginFolderDataMissing ?? false,
        isUserStateUnreadable: flags.isUserStateUnreadable ?? false,
        isShardFolderHiddenFromSync: flags.isShardFolderHiddenFromSync ?? false,
      };
      const leaf = {
        app: new App(),
      } as unknown as import("obsidian").WorkspaceLeaf;
      const view = new RssDashboardView(
        leaf,
        plugin as never,
      ) as unknown as ViewWithAlert;
      const container = document.body.createDiv();
      view.renderSettingsLoadFailedAlert(container);
      return container;
    }

    const bannerSelector = ".rss-settings-load-failed-banner";

    it("shows the alert with no more specific alert active", () => {
      expect(renderInView({}).querySelector(bannerSelector)).not.toBeNull();
    });

    it("shows the alert even with the filter status bar off", () => {
      expect(
        renderInView({ showFilterStatusBar: false }).querySelector(
          bannerSelector,
        ),
      ).not.toBeNull();
    });

    it.each([
      "isPluginFolderDataMissing",
      "isUserStateUnreadable",
      "isShardFolderHiddenFromSync",
    ] as const)("yields when %s is true", (flag) => {
      expect(
        renderInView({ [flag]: true }).querySelector(bannerSelector),
      ).toBeNull();
    });
  });
});
