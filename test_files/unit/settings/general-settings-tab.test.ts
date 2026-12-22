import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Platform } from "obsidian";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import {
  renderGeneralSettingsTab,
  type GeneralSettingsPlugin,
} from "./support/render-general-page";
import { RetentionChangeConfirmModal } from "../../../src/settings/modals/settings-modals";
import { ProxyCheckStore } from "../../../src/utils/proxy-check";
import {
  AUTO_PROXY_URL,
  PREDEFINED_PROXIES,
} from "../../../src/utils/proxy-utils";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { isToggleOn, setToggle } from "../test-toggle-helpers";

function cloneSettings(): typeof DEFAULT_SETTINGS {
  return JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as typeof DEFAULT_SETTINGS;
}

function getSettingByName(containerEl: HTMLElement, name: string): HTMLElement {
  const setting = Array.from(
    containerEl.querySelectorAll<HTMLElement>(".setting-item"),
  ).find(
    (element) =>
      element.querySelector(".setting-item-name")?.textContent === name,
  );

  if (!setting) {
    throw new Error(`Could not find setting: ${name}`);
  }

  return setting;
}

function flushPromises(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

describe("renderGeneralSettingsTab() retention protections", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
    vi.restoreAllMocks();
  });

  it("renders retention protection toggles from settings and immediately persists enabled protections", async () => {
    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const settings = cloneSettings();
    settings.protectStarred = false;
    settings.protectSaved = false;
    settings.protectTagged = false;
    settings.protectUnread = false;
    const saveSettings = vi.fn(async () => {});
    const plugin = {
      app: { workspace: { revealLeaf: vi.fn(async () => {}) } },
      settings,
      saveSettings,
      getActiveDashboardView: vi.fn(async () => null),
      proxyCheckStore: new ProxyCheckStore(),
      importPortableDataBundleFromFile: vi.fn(async () => {}),
      exportPortableDataBundle: vi.fn(async () => {}),
      applyFeedLimitsToAllFeeds: vi.fn(async () => {}),
      refreshFeeds: vi.fn(async () => {}),
      settingTab: null,
    } as unknown as GeneralSettingsPlugin;

    renderGeneralSettingsTab(containerEl, plugin);

    expect(containerEl.textContent).toContain("Protected from auto-deletion");

    const protections = [
      ["Protect starred articles", "protectStarred", true],
      ["Protect saved articles", "protectSaved", true],
      ["Protect tagged articles", "protectTagged", true],
      ["Protect unread articles", "protectUnread", true],
    ] as const;

    for (const [label, settingKey, nextValue] of protections) {
      const toggle = getSettingByName(containerEl, label).querySelector(
        'input[type="checkbox"]',
      ) as HTMLInputElement;
      expect(isToggleOn(toggle)).toBe(settings[settingKey]);

      setToggle(toggle, nextValue);
      await flushPromises();

      expect(settings[settingKey]).toBe(nextValue);
    }

    expect(saveSettings).toHaveBeenCalledTimes(4);
  });

  it("renders the first-seen-date fallback toggle, off by default, and persists changes immediately", async () => {
    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const settings = cloneSettings();
    const saveSettings = vi.fn(async () => {});
    const plugin = {
      app: { workspace: { revealLeaf: vi.fn(async () => {}) } },
      settings,
      saveSettings,
      getActiveDashboardView: vi.fn(async () => null),
      proxyCheckStore: new ProxyCheckStore(),
      importPortableDataBundleFromFile: vi.fn(async () => {}),
      exportPortableDataBundle: vi.fn(async () => {}),
      applyFeedLimitsToAllFeeds: vi.fn(async () => {}),
      refreshFeeds: vi.fn(async () => {}),
      settingTab: null,
    } as unknown as GeneralSettingsPlugin;

    renderGeneralSettingsTab(containerEl, plugin);

    const toggle = getSettingByName(
      containerEl,
      "Use first-seen date for undated items",
    ).querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(isToggleOn(toggle)).toBe(false);
    expect(settings.useFirstSeenDateFallback).toBe(false);

    setToggle(toggle, true);
    await flushPromises();

    expect(settings.useFirstSeenDateFallback).toBe(true);
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("confirms and immediately applies a disabled retention protection", async () => {
    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const settings = cloneSettings();
    const saveSettings = vi.fn(async () => {});
    const applyFeedLimitsToAllFeeds = vi.fn(async () => {});
    const plugin = {
      app: { workspace: { revealLeaf: vi.fn(async () => {}) } },
      settings,
      saveSettings,
      getActiveDashboardView: vi.fn(async () => null),
      proxyCheckStore: new ProxyCheckStore(),
      importPortableDataBundleFromFile: vi.fn(async () => {}),
      exportPortableDataBundle: vi.fn(async () => {}),
      applyFeedLimitsToAllFeeds,
      refreshFeeds: vi.fn(async () => {}),
      settingTab: null,
    } as unknown as GeneralSettingsPlugin;
    const openModal = vi
      .spyOn(RetentionChangeConfirmModal.prototype, "open")
      .mockImplementation(() => {});
    vi.spyOn(
      RetentionChangeConfirmModal.prototype,
      "waitForClose",
    ).mockResolvedValue("apply-now");

    renderGeneralSettingsTab(containerEl, plugin);

    const toggle = getSettingByName(
      containerEl,
      "Protect starred articles",
    ).querySelector('input[type="checkbox"]') as HTMLInputElement;
    setToggle(toggle, false);
    await flushPromises();
    await flushPromises();

    expect(openModal).toHaveBeenCalledTimes(1);
    expect(settings.protectStarred).toBe(false);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(applyFeedLimitsToAllFeeds).toHaveBeenCalledTimes(1);
  });

  it("saves a destructive change for the next refresh without pruning immediately", async () => {
    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const settings = cloneSettings();
    const saveSettings = vi.fn(async () => {});
    const applyFeedLimitsToAllFeeds = vi.fn(async () => {});
    const plugin = {
      app: { workspace: { revealLeaf: vi.fn(async () => {}) } },
      settings,
      saveSettings,
      getActiveDashboardView: vi.fn(async () => null),
      proxyCheckStore: new ProxyCheckStore(),
      importPortableDataBundleFromFile: vi.fn(async () => {}),
      exportPortableDataBundle: vi.fn(async () => {}),
      applyFeedLimitsToAllFeeds,
      refreshFeeds: vi.fn(async () => {}),
      settingTab: null,
    } as unknown as GeneralSettingsPlugin;
    const openModal = vi
      .spyOn(RetentionChangeConfirmModal.prototype, "open")
      .mockImplementation(() => {});
    vi.spyOn(
      RetentionChangeConfirmModal.prototype,
      "waitForClose",
    ).mockResolvedValue("apply-on-next-refresh");

    renderGeneralSettingsTab(containerEl, plugin);

    const durationSelect = getSettingByName(
      containerEl,
      "Default auto delete duration (new feeds)",
    ).querySelector("select") as HTMLSelectElement;
    durationSelect.value = "7";
    durationSelect.dispatchEvent(new Event("change"));
    await flushPromises();
    await flushPromises();

    expect(openModal).toHaveBeenCalledTimes(1);
    expect(settings.defaultAutoDeleteDuration).toBe(7);
    expect(saveSettings).toHaveBeenCalledTimes(1);
    expect(applyFeedLimitsToAllFeeds).not.toHaveBeenCalled();
  });

  it("rolls back a cancelled destructive protection change without saving", async () => {
    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const settings = cloneSettings();
    const saveSettings = vi.fn(async () => {});
    const applyFeedLimitsToAllFeeds = vi.fn(async () => {});
    const plugin = {
      app: { workspace: { revealLeaf: vi.fn(async () => {}) } },
      settings,
      saveSettings,
      getActiveDashboardView: vi.fn(async () => null),
      proxyCheckStore: new ProxyCheckStore(),
      importPortableDataBundleFromFile: vi.fn(async () => {}),
      exportPortableDataBundle: vi.fn(async () => {}),
      applyFeedLimitsToAllFeeds,
      refreshFeeds: vi.fn(async () => {}),
      settingTab: null,
    } as unknown as GeneralSettingsPlugin;
    const openModal = vi
      .spyOn(RetentionChangeConfirmModal.prototype, "open")
      .mockImplementation(() => {});
    vi.spyOn(
      RetentionChangeConfirmModal.prototype,
      "waitForClose",
    ).mockResolvedValue("cancel");

    renderGeneralSettingsTab(containerEl, plugin);

    const toggle = getSettingByName(
      containerEl,
      "Protect saved articles",
    ).querySelector('input[type="checkbox"]') as HTMLInputElement;
    setToggle(toggle, false);
    await flushPromises();
    await flushPromises();

    expect(openModal).toHaveBeenCalledTimes(1);
    // The page redraws, so the row shows the stored value again.
    expect(
      isToggleOn(
        getSettingByName(containerEl, "Protect saved articles").querySelector(
          'input[type="checkbox"]',
        ) as HTMLInputElement,
      ),
    ).toBe(true);
    expect(settings.protectSaved).toBe(true);
    expect(saveSettings).not.toHaveBeenCalled();
    expect(applyFeedLimitsToAllFeeds).not.toHaveBeenCalled();
  });

  it("restores the previous duration when a shorter retention period is cancelled", async () => {
    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const settings = cloneSettings();
    const saveSettings = vi.fn(async () => {});
    const plugin = {
      app: { workspace: { revealLeaf: vi.fn(async () => {}) } },
      settings,
      saveSettings,
      getActiveDashboardView: vi.fn(async () => null),
      proxyCheckStore: new ProxyCheckStore(),
      importPortableDataBundleFromFile: vi.fn(async () => {}),
      exportPortableDataBundle: vi.fn(async () => {}),
      applyFeedLimitsToAllFeeds: vi.fn(async () => {}),
      refreshFeeds: vi.fn(async () => {}),
      settingTab: null,
    } as unknown as GeneralSettingsPlugin;
    vi.spyOn(RetentionChangeConfirmModal.prototype, "open").mockImplementation(
      () => {},
    );
    vi.spyOn(
      RetentionChangeConfirmModal.prototype,
      "waitForClose",
    ).mockResolvedValue("cancel");

    renderGeneralSettingsTab(containerEl, plugin);

    const durationSelect = getSettingByName(
      containerEl,
      "Default auto delete duration (new feeds)",
    ).querySelector("select") as HTMLSelectElement;
    durationSelect.value = "7";
    durationSelect.dispatchEvent(new Event("change"));
    await flushPromises();
    await flushPromises();

    expect(durationSelect.value).toBe("30");
    expect(settings.defaultAutoDeleteDuration).toBe(30);
    expect(saveSettings).not.toHaveBeenCalled();
  });

  it("immediately saves non-destructive retention changes without opening a modal", async () => {
    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const settings = cloneSettings();
    settings.protectUnread = false;
    const saveSettings = vi.fn(async () => {});
    const plugin = {
      app: { workspace: { revealLeaf: vi.fn(async () => {}) } },
      settings,
      saveSettings,
      getActiveDashboardView: vi.fn(async () => null),
      proxyCheckStore: new ProxyCheckStore(),
      importPortableDataBundleFromFile: vi.fn(async () => {}),
      exportPortableDataBundle: vi.fn(async () => {}),
      applyFeedLimitsToAllFeeds: vi.fn(async () => {}),
      refreshFeeds: vi.fn(async () => {}),
      settingTab: null,
    } as unknown as GeneralSettingsPlugin;
    const openModal = vi.spyOn(RetentionChangeConfirmModal.prototype, "open");

    renderGeneralSettingsTab(containerEl, plugin);

    const durationSelect = getSettingByName(
      containerEl,
      "Default auto delete duration (new feeds)",
    ).querySelector("select") as HTMLSelectElement;
    durationSelect.value = "60";
    durationSelect.dispatchEvent(new Event("change"));
    const unreadToggle = getSettingByName(
      containerEl,
      "Protect unread articles",
    ).querySelector('input[type="checkbox"]') as HTMLInputElement;
    setToggle(unreadToggle, true);
    await flushPromises();

    expect(openModal).not.toHaveBeenCalled();
    expect(settings.defaultAutoDeleteDuration).toBe(60);
    expect(settings.protectUnread).toBe(true);
    expect(saveSettings).toHaveBeenCalledTimes(2);
  });
});

describe("renderGeneralSettingsTab() reader view location", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
    vi.restoreAllMocks();
    Platform.isMobile = false;
  });

  afterEach(() => {
    Platform.isMobile = false;
  });

  it("does not offer an external browser choice for reader or saved article locations", () => {
    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const plugin = {
      app: { workspace: { revealLeaf: vi.fn(async () => {}) } },
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      proxyCheckStore: new ProxyCheckStore(),
      importPortableDataBundleFromFile: vi.fn(async () => {}),
      exportPortableDataBundle: vi.fn(async () => {}),
      applyFeedLimitsToAllFeeds: vi.fn(async () => {}),
      refreshFeeds: vi.fn(async () => {}),
      settingTab: null,
    } as unknown as GeneralSettingsPlugin;

    renderGeneralSettingsTab(containerEl, plugin);

    const readerOptions = Array.from(
      getSettingByName(containerEl, "Reader view location").querySelectorAll(
        "option",
      ),
    ).map((option) => option.value);
    const savedArticleOptions = Array.from(
      getSettingByName(
        containerEl,
        "Saved article open location",
      ).querySelectorAll("option"),
    ).map((option) => option.value);

    expect(readerOptions).toEqual([
      "main",
      "main-tab",
      "right-sidebar",
      "left-sidebar",
      "inline",
    ]);
    expect(savedArticleOptions).toEqual([
      "main",
      "right-sidebar",
      "left-sidebar",
      "inline",
    ]);
  });

  it("labels the Reader main location without changing saved article copy", () => {
    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const plugin = {
      app: { workspace: { revealLeaf: vi.fn(async () => {}) } },
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      proxyCheckStore: new ProxyCheckStore(),
      importPortableDataBundleFromFile: vi.fn(async () => {}),
      exportPortableDataBundle: vi.fn(async () => {}),
      applyFeedLimitsToAllFeeds: vi.fn(async () => {}),
      refreshFeeds: vi.fn(async () => {}),
      settingTab: null,
    } as unknown as GeneralSettingsPlugin;

    renderGeneralSettingsTab(containerEl, plugin);

    const readerMainOption = getSettingByName(
      containerEl,
      "Reader view location",
    ).querySelector<HTMLOptionElement>('option[value="main"]');
    const savedArticleMainOption = getSettingByName(
      containerEl,
      "Saved article open location",
    ).querySelector<HTMLOptionElement>('option[value="main"]');

    const readerTabOption = getSettingByName(
      containerEl,
      "Reader view location",
    ).querySelector<HTMLOptionElement>('option[value="main-tab"]');

    expect(readerMainOption?.textContent).toBe("Main view (split)");
    expect(readerTabOption?.textContent).toBe("Main view (tab)");
    expect(savedArticleMainOption?.textContent).toBe("Main view (split)");
  });

  it("offers only main and inline reader locations on mobile", () => {
    Platform.isMobile = true;
    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const plugin = {
      app: { workspace: { revealLeaf: vi.fn(async () => {}) } },
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      proxyCheckStore: new ProxyCheckStore(),
      importPortableDataBundleFromFile: vi.fn(async () => {}),
      exportPortableDataBundle: vi.fn(async () => {}),
      applyFeedLimitsToAllFeeds: vi.fn(async () => {}),
      refreshFeeds: vi.fn(async () => {}),
      settingTab: null,
    } as unknown as GeneralSettingsPlugin;

    renderGeneralSettingsTab(containerEl, plugin);

    const options = Array.from(
      getSettingByName(
        containerEl,
        "Reader view location",
      ).querySelectorAll<HTMLOptionElement>("option"),
    ).map((option) => option.value);
    expect(options).toEqual(["main", "inline"]);
  });

  it("shows main on mobile for a saved sidebar location without overwriting it", () => {
    Platform.isMobile = true;
    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const settings = cloneSettings();
    settings.readerViewLocation = "right-sidebar";
    const plugin = {
      app: { workspace: { revealLeaf: vi.fn(async () => {}) } },
      settings,
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      proxyCheckStore: new ProxyCheckStore(),
      importPortableDataBundleFromFile: vi.fn(async () => {}),
      exportPortableDataBundle: vi.fn(async () => {}),
      applyFeedLimitsToAllFeeds: vi.fn(async () => {}),
      refreshFeeds: vi.fn(async () => {}),
      settingTab: null,
    } as unknown as GeneralSettingsPlugin;

    renderGeneralSettingsTab(containerEl, plugin);

    expect(
      getSettingByName(containerEl, "Reader view location").querySelector(
        "select",
      )?.value,
    ).toBe("main");
    expect(settings.readerViewLocation).toBe("right-sidebar");
  });
});

describe("renderGeneralSettingsTab() keyboard shortcuts", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
    vi.restoreAllMocks();
  });

  it("puts a Keyboard shortcuts row with a View button at the top, above View style", () => {
    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const openShortcutHelp = vi.fn();
    const plugin = {
      app: { workspace: { revealLeaf: vi.fn(async () => {}) } },
      settings: cloneSettings(),
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      proxyCheckStore: new ProxyCheckStore(),
      importPortableDataBundleFromFile: vi.fn(async () => {}),
      exportPortableDataBundle: vi.fn(async () => {}),
      applyFeedLimitsToAllFeeds: vi.fn(async () => {}),
      refreshFeeds: vi.fn(async () => {}),
      settingTab: null,
      openShortcutHelp,
    } as unknown as GeneralSettingsPlugin;

    renderGeneralSettingsTab(containerEl, plugin);

    const names = Array.from(
      containerEl.querySelectorAll(".setting-item-name"),
    ).map((element) => element.textContent);
    expect(names[0]).toBe("View style and locations");
    expect(names[1]).toBe("Keyboard shortcuts");
    expect(names[2]).toBe("View style");

    const button = getSettingByName(
      containerEl,
      "Keyboard shortcuts",
    ).querySelector("button");
    expect(button?.textContent).toBe("View");

    button?.click();
    expect(openShortcutHelp).toHaveBeenCalledTimes(1);
  });
});

describe("renderGeneralSettingsTab() proxy URL dropdown", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
    vi.restoreAllMocks();
  });

  interface ProxyRow {
    row: HTMLDivElement;
    settings: typeof DEFAULT_SETTINGS;
    dropdown: HTMLSelectElement;
    saveButton: HTMLButtonElement | undefined;
  }

  /** Renders the tab for one saved proxy URL and returns the Proxy URL row. */
  function renderProxyRow(corsProxyUrl: string): ProxyRow {
    const containerEl = createDiv();
    document.body.appendChild(containerEl);
    const settings = cloneSettings();
    settings.corsProxyUrl = corsProxyUrl;
    const plugin = {
      app: { workspace: { revealLeaf: vi.fn(async () => {}) } },
      settings,
      saveSettings: vi.fn(async () => {}),
      getActiveDashboardView: vi.fn(async () => null),
      proxyCheckStore: new ProxyCheckStore(),
      importPortableDataBundleFromFile: vi.fn(async () => {}),
      exportPortableDataBundle: vi.fn(async () => {}),
      applyFeedLimitsToAllFeeds: vi.fn(async () => {}),
      refreshFeeds: vi.fn(async () => {}),
      settingTab: null,
    } as unknown as GeneralSettingsPlugin;

    renderGeneralSettingsTab(containerEl, plugin);

    const row = containerEl.querySelector<HTMLDivElement>(
      ".rss-proxy-setting-item",
    );
    if (!row) throw new Error("Could not find the Proxy URL row");
    const dropdown = row.querySelector<HTMLSelectElement>("select");
    if (!dropdown) throw new Error("Could not find the proxy dropdown");
    return {
      row,
      settings,
      dropdown,
      saveButton: Array.from(row.querySelectorAll("button")).find(
        (element) => element.getAttribute("aria-label") === "Save proxy URL",
      ),
    };
  }

  function proxyField(row: HTMLElement): HTMLInputElement {
    const input = row.querySelector<HTMLInputElement>("input[type=text]");
    if (!input) throw new Error("Could not find the proxy URL field");
    return input;
  }

  function clearButton(row: HTMLElement): HTMLButtonElement {
    const button = row.querySelector<HTMLButtonElement>(
      'button[aria-label="Clear proxy URL"]',
    );
    if (!button) throw new Error("Could not find the Clear proxy URL button");
    return button;
  }

  it("shows the auto option, with the save button hidden, while the setting is auto", async () => {
    const { dropdown, saveButton } = renderProxyRow(AUTO_PROXY_URL);
    await flushPromises();

    expect(dropdown.value).toBe(AUTO_PROXY_URL);
    expect(saveButton?.style.display).toBe("none");
  });

  it("shows a built-in proxy's own option while it is saved", () => {
    const url = PREDEFINED_PROXIES[1]?.url ?? "";

    expect(renderProxyRow(url).dropdown.value).toBe(url);
  });

  it("shows the custom option while a custom URL is saved", () => {
    expect(renderProxyRow("https://proxy.test/?url=").dropdown.value).toBe(
      "custom",
    );
  });

  it("shows the empty option while no proxy is saved", () => {
    expect(renderProxyRow("").dropdown.value).toBe("");
  });

  it("returns the dropdown to the empty option when the proxy URL is cleared", async () => {
    const { row, settings, dropdown, saveButton } = renderProxyRow(
      "https://proxy.test/?url=",
    );
    await flushPromises();
    expect(saveButton?.style.display).not.toBe("none");

    clearButton(row).click();
    await flushPromises();

    expect(settings.corsProxyUrl).toBe("");
    expect(proxyField(row).value).toBe("");
    expect(dropdown.value).toBe("");
    expect(saveButton?.style.display).toBe("none");
  });

  it("shows the saved option when a built-in URL is saved over a custom one", async () => {
    const { row, settings, dropdown } = renderProxyRow(
      "https://proxy.test/?url=",
    );
    await flushPromises();
    const save = row.querySelector<HTMLButtonElement>(
      'button[aria-label="Save proxy URL"]',
    );
    if (!save) throw new Error("Could not find the Save proxy URL button");
    const builtIn = PREDEFINED_PROXIES[0]?.url ?? "";

    const field = proxyField(row);
    field.value = builtIn;
    field.dispatchEvent(new Event("input"));
    save.click();
    await flushPromises();
    await flushPromises();

    expect(settings.corsProxyUrl).toBe(builtIn);
    expect(dropdown.value).toBe(builtIn);
  });

  it("shows the custom option once a typed URL is committed over a built-in proxy", async () => {
    const { row, settings, dropdown } = renderProxyRow(
      PREDEFINED_PROXIES[0]?.url ?? "",
    );

    const field = proxyField(row);
    field.value = "https://proxy.test/?url=";
    field.dispatchEvent(new Event("input"));
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await flushPromises();
    await flushPromises();

    expect(settings.corsProxyUrl).toBe("https://proxy.test/?url=");
    expect(dropdown.value).toBe("custom");
  });
});
