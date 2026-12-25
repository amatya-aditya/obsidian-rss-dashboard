import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import {
  FactoryResetConfirmModal,
  renderImportExportSettingsSections,
} from "../../../src/settings/tabs/import-export-settings-sections";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { findFileActionButton } from "./import-export-file-type";
import type RssDashboardPlugin from "../../../main";
import type { ImportResult } from "../../../src/services/import-confirmation-model";

// The OPML and starred modals are opened with the plugin; record how.
const opened = vi.hoisted(() => ({
  opml: [] as unknown[][],
  starred: [] as unknown[][],
}));

vi.mock("../../../src/modals/import-opml-modal", () => ({
  ImportOpmlModal: class {
    constructor(...args: unknown[]) {
      opened.opml.push(args);
    }
    open(): void {
      opened.opml.push(["open"]);
    }
  },
}));

vi.mock("../../../src/modals/import-starred-modal", () => ({
  ImportStarredModal: class {
    constructor(...args: unknown[]) {
      opened.starred.push(args);
    }
    open(): void {
      opened.starred.push(["open"]);
    }
  },
}));

function flushPromises(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

type FixtureOptions = {
  hasDashboard?: boolean;
};

function createFixture(options: FixtureOptions = {}) {
  const containerEl = document.body.appendChild(createDiv());
  const settings = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as typeof DEFAULT_SETTINGS;
  const app = obsidian.App.createMock();
  const calls: string[] = [];
  const revealLeaf = vi.fn(async () => {
    calls.push("revealLeaf");
  });
  (app.workspace as unknown as { revealLeaf: unknown }).revealLeaf = revealLeaf;
  const dashboard = {
    leaf: { id: "leaf" },
    render: vi.fn(() => {
      calls.push("dashboard.render");
    }),
  };
  const method = (name: string, result?: unknown) =>
    vi.fn(async () => {
      calls.push(name);
      return result;
    });
  const plugin = {
    app,
    settings,
    saveSettings: method("save"),
    getActiveDashboardView: vi.fn(async () => {
      calls.push("getActiveDashboardView");
      return options.hasDashboard === false ? null : dashboard;
    }),
    exportDataJson: method("exportDataJson"),
    copyDataJsonToClipboard: method("copyDataJsonToClipboard"),
    importLegacyDataJsonFromFile: method(
      "importLegacyDataJsonFromFile",
      "committed" satisfies ImportResult,
    ),
    exportPortableDataBundle: method("exportPortableDataBundle"),
    copyPortableDataBundleToClipboard: method(
      "copyPortableDataBundleToClipboard",
    ),
    importPortableDataBundleFromFile: method(
      "importPortableDataBundleFromFile",
      "committed" satisfies ImportResult,
    ),
    exportFeedBundle: method("exportFeedBundle"),
    copyFeedBundleToClipboard: method("copyFeedBundleToClipboard"),
    importFeedBundleFromFile: method(
      "importFeedBundleFromFile",
      "committed" satisfies ImportResult,
    ),
    exportSettingsBundle: method("exportSettingsBundle"),
    copySettingsBundleToClipboard: method("copySettingsBundleToClipboard"),
    importSettingsBundleFromFile: method(
      "importSettingsBundleFromFile",
      "committed" satisfies ImportResult,
    ),
    exportUserSettingsJson: method("exportUserSettingsJson"),
    copyUserSettingsJsonToClipboard: method("copyUserSettingsJsonToClipboard"),
    importUserSettingsJsonFromFile: method(
      "importUserSettingsJsonFromFile",
      "committed" satisfies ImportResult,
    ),
    exportOpml: vi.fn(() => {
      calls.push("exportOpml");
    }),
    copyOpmlToClipboard: method("copyOpmlToClipboard"),
    performFactoryReset: method("performFactoryReset"),
  };
  renderImportExportSettingsSections(
    containerEl,
    plugin as unknown as RssDashboardPlugin,
  );
  return { containerEl, plugin, settings, dashboard, calls, app };
}

type Fixture = ReturnType<typeof createFixture>;

function buttons(containerEl: HTMLElement): HTMLButtonElement[] {
  return Array.from(containerEl.querySelectorAll<HTMLButtonElement>("button"));
}

function buttonByText(containerEl: HTMLElement, text: string) {
  const match = findFileActionButton(containerEl, text);
  if (!match) throw new Error(`Button not found: ${text}`);
  return match;
}

function buttonByLabel(containerEl: HTMLElement, label: string) {
  const match = findFileActionButton(containerEl, label);
  if (!match) throw new Error(`Button not found: ${label}`);
  return match;
}

function settingByName(containerEl: HTMLElement, name: string): HTMLElement {
  const match = Array.from(containerEl.querySelectorAll(".setting-item")).find(
    (el) => el.querySelector(".setting-item-name")?.textContent === name,
  );
  if (!match) throw new Error(`Setting not found: ${name}`);
  return match as HTMLElement;
}

/** Clicks an import button, then returns the file input it appended. */
function clickImport(containerEl: HTMLElement, label: string) {
  buttonByText(containerEl, label).click();
  const inputs =
    document.body.querySelectorAll<HTMLInputElement>('input[type="file"]');
  return inputs[inputs.length - 1];
}

async function pickFile(input: HTMLInputElement, text: string) {
  Object.defineProperty(input, "files", {
    value: [new File([text], "picked.json")],
  });
  input.onchange?.(new Event("change"));
  await flushPromises();
}

async function pickNothing(input: HTMLInputElement) {
  Object.defineProperty(input, "files", { value: [] });
  input.onchange?.(new Event("change"));
  await flushPromises();
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  opened.opml.length = 0;
  opened.starred.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("renderImportExportSettingsSections() layout", () => {
  function fileType(containerEl: HTMLElement): HTMLSelectElement {
    const select = containerEl.querySelector("select");
    if (!select) throw new Error("No file type dropdown");
    return select;
  }

  function choose(containerEl: HTMLElement, name: string): void {
    const select = fileType(containerEl);
    const option = Array.from(select.options).find((o) => o.text === name);
    if (!option) throw new Error(`No file type: ${name}`);
    select.value = option.value;
    select.dispatchEvent(new Event("change"));
  }

  const summary = (containerEl: HTMLElement) =>
    buttons(containerEl).map(
      (b) => b.textContent || b.getAttribute("aria-label"),
    );

  it("renders the sections in order", () => {
    const { containerEl } = createFixture();
    const names = Array.from(
      containerEl.querySelectorAll<HTMLElement>(".setting-item-name"),
    )
      .map((el) => el.textContent)
      .filter((name) => name);
    expect(names).toEqual(["File type", "Starred imports", "Factory reset"]);
  });

  it("offers every file type and opens on the portable data bundle", () => {
    const { containerEl } = createFixture();
    const select = fileType(containerEl);
    expect(Array.from(select.options).map((option) => option.text)).toEqual([
      "Portable data bundle",
      "Feed bundle",
      "App preferences",
      "Feed list (OPML)",
      "User preferences file",
      "Legacy data.json",
    ]);
    expect(select.selectedOptions[0]?.text).toBe("Portable data bundle");
    expect(select.getAttribute("aria-label")).toBe("File type");
  });

  it.each([
    [
      "Portable data bundle",
      "Import portable data bundle",
      "Export portable data bundle",
      "Copy portable data bundle to clipboard",
      "Everything: settings, feeds, folders, tags, articles",
    ],
    [
      "Feed bundle",
      "Import feed bundle",
      "Export feed bundle",
      "Copy feed bundle to clipboard",
      "no app settings",
    ],
    [
      "App preferences",
      "Import settings bundle",
      "Export settings bundle",
      "Copy settings bundle to clipboard",
      "no feeds, folders, tags, or articles",
    ],
    [
      "Feed list (OPML)",
      "Import OPML/XML",
      "Export OPML",
      "Copy feeds.opml to clipboard",
      "update, which adds new feeds, and replace",
    ],
    [
      "User preferences file",
      "Import user preferences",
      "Export user preferences",
      "Copy user preferences to clipboard",
      "rss-dashboard-user-preferences.json",
    ],
    [
      "Legacy data.json",
      "Import legacy data.json",
      "Export legacy data.json",
      "Copy legacy data.json to clipboard",
      "one file in the older format",
    ],
  ])("shows only the actions of %s", (name, ...expected) => {
    const { containerEl } = createFixture();
    const description = expected.pop() ?? "";
    choose(containerEl, "Legacy data.json");
    choose(containerEl, name);
    expect(summary(containerEl)).toEqual([
      ...expected,
      "Import starred articles",
      "Factory reset",
    ]);
    const row = settingByName(containerEl, "File type");
    expect(row.querySelector("[aria-live]")?.textContent).toContain(
      description,
    );
  });

  it("keeps the buttons off for every file type while storage is read-only", () => {
    const { containerEl, plugin } = createFixture();
    Object.assign(plugin, {
      isStorageWriteBlocked: true,
      isStagedArrivalReadOnly: true,
    });
    for (const option of Array.from(fileType(containerEl).options)) {
      choose(containerEl, option.text);
      expect(
        Array.from(
          containerEl
            .querySelectorAll<HTMLButtonElement>(
              ".rss-dashboard-import-export-actions",
            )[0]
            ?.querySelectorAll("button") ?? [],
        ).map((button) => button.disabled),
      ).toEqual([true, true, true]);
    }
  });
});

describe("legacy data.json", () => {
  it("opens a JSON file picker appended to the body", () => {
    const { containerEl } = createFixture();
    const input = clickImport(containerEl, "Import legacy data.json");
    expect(input.parentElement).toBe(document.body);
    expect(input.getAttribute("type")).toBe("file");
    expect(input.getAttribute("accept")).toBe(".json,.backup,application/json");
  });

  it("does nothing when no file is chosen", async () => {
    const { containerEl, plugin } = createFixture();
    const input = clickImport(containerEl, "Import legacy data.json");
    await pickNothing(input);
    expect(plugin.importLegacyDataJsonFromFile).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("Import successful");
  });

  it("imports the file through the plugin, reveals the dashboard, then confirms", async () => {
    const { containerEl, plugin, dashboard, calls, app } = createFixture();
    const input = clickImport(containerEl, "Import legacy data.json");
    await pickFile(input, '{"feeds":[]}');

    expect(calls).toEqual([
      "importLegacyDataJsonFromFile",
      "getActiveDashboardView",
      "revealLeaf",
    ]);
    expect(plugin.importLegacyDataJsonFromFile).toHaveBeenCalledWith(
      expect.objectContaining({ name: "picked.json" }),
    );
    expect(app.workspace.revealLeaf).toHaveBeenCalledWith(dashboard.leaf);
    expect(document.body.textContent).toContain("Import successful");
    expect(document.body.textContent).toContain(
      "Data imported successfully! Your dashboard has been updated.",
    );
  });

  it("still confirms when no dashboard view is open", async () => {
    const { containerEl, calls } = createFixture({ hasDashboard: false });
    const input = clickImport(containerEl, "Import legacy data.json");
    await pickFile(input, '{"feeds":[]}');
    expect(calls).toEqual([
      "importLegacyDataJsonFromFile",
      "getActiveDashboardView",
    ]);
    expect(document.body.textContent).toContain("Import successful");
  });

  it("still confirms when the dashboard cannot be revealed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { containerEl, app } = createFixture();
    vi.mocked(app.workspace.revealLeaf).mockRejectedValue(new Error("boom"));
    const input = clickImport(containerEl, "Import legacy data.json");
    await pickFile(input, '{"feeds":[]}');
    expect(document.body.textContent).toContain("Import successful");
  });

  it("shows no success window for a canceled import", async () => {
    const { containerEl, plugin, calls } = createFixture();
    plugin.importLegacyDataJsonFromFile.mockResolvedValue("canceled");
    const input = clickImport(containerEl, "Import legacy data.json");
    await pickFile(input, '{"feeds":[]}');
    expect(calls).toEqual([]);
    expect(document.body.textContent).not.toContain("Import successful");
  });

  it("shows why an import failed, and no success window", async () => {
    const notice = vi.spyOn(console, "debug");
    const { containerEl, plugin } = createFixture();
    plugin.importLegacyDataJsonFromFile.mockRejectedValue(new Error("boom"));
    const input = clickImport(containerEl, "Import legacy data.json");
    await pickFile(input, "{}");
    expect(notice).toHaveBeenCalledWith("[Stub Notice]", "Import failed: boom");
    expect(document.body.textContent).not.toContain("Import successful");
  });

  it("exports and copies through the plugin", () => {
    const { containerEl, plugin } = createFixture();
    buttonByText(containerEl, "Export legacy data.json").click();
    buttonByLabel(containerEl, "Copy legacy data.json to clipboard").click();
    expect(plugin.exportDataJson).toHaveBeenCalledTimes(1);
    expect(plugin.copyDataJsonToClipboard).toHaveBeenCalledTimes(1);
  });
});

describe("bundle and preference files", () => {
  const sections = [
    {
      label: "Import portable data bundle",
      exportLabel: "Export portable data bundle",
      copyLabel: "Copy portable data bundle to clipboard",
      importer: "importPortableDataBundleFromFile",
      exporter: "exportPortableDataBundle",
      copier: "copyPortableDataBundleToClipboard",
      success: "Portable data bundle imported successfully!",
      failure: "Portable data bundle import failed: ",
    },
    {
      label: "Import feed bundle",
      exportLabel: "Export feed bundle",
      copyLabel: "Copy feed bundle to clipboard",
      importer: "importFeedBundleFromFile",
      exporter: "exportFeedBundle",
      copier: "copyFeedBundleToClipboard",
      success: "Feed bundle imported successfully!",
      failure: "Feed bundle import failed: ",
    },
    {
      label: "Import settings bundle",
      exportLabel: "Export settings bundle",
      copyLabel: "Copy settings bundle to clipboard",
      importer: "importSettingsBundleFromFile",
      exporter: "exportSettingsBundle",
      copier: "copySettingsBundleToClipboard",
      success: "Settings bundle imported successfully!",
      failure: "Settings bundle import failed: ",
    },
    {
      label: "Import user preferences",
      exportLabel: "Export user preferences",
      copyLabel: "Copy user preferences to clipboard",
      importer: "importUserSettingsJsonFromFile",
      exporter: "exportUserSettingsJson",
      copier: "copyUserSettingsJsonToClipboard",
      success: "User preferences imported successfully!",
      failure: "Import failed: ",
    },
  ] as const;

  describe.each(sections)("$label", (section) => {
    function run(fixture: Fixture) {
      return clickImport(fixture.containerEl, section.label);
    }

    it("opens a JSON file picker appended to the body", () => {
      const input = run(createFixture());
      expect(input.parentElement).toBe(document.body);
      expect(input.getAttribute("accept")).toBe(
        ".json,.backup,application/json",
      );
    });

    it("does nothing when no file is chosen", async () => {
      const fixture = createFixture();
      await pickNothing(run(fixture));
      expect(fixture.plugin[section.importer]).not.toHaveBeenCalled();
    });

    it("passes the chosen file to the plugin and confirms a commit", async () => {
      const fixture = createFixture();
      await pickFile(run(fixture), "{}");
      expect(fixture.plugin[section.importer]).toHaveBeenCalledTimes(1);
      const [file] = (
        fixture.plugin[section.importer].mock.calls as unknown as [File][]
      )[0];
      expect(file.name).toBe("picked.json");
      expect(document.body.textContent).toContain("Import successful");
      expect(document.body.textContent).toContain(section.success);
    });

    it("stays silent when the import is canceled", async () => {
      const fixture = createFixture();
      fixture.plugin[section.importer].mockResolvedValue("canceled");
      await pickFile(run(fixture), "{}");
      expect(document.body.textContent).not.toContain("Import successful");
    });

    it("shows the error message in a notice when the import throws", async () => {
      const notice = vi.spyOn(console, "debug");
      const fixture = createFixture();
      fixture.plugin[section.importer].mockRejectedValue(new Error("bad"));
      await pickFile(run(fixture), "{}");
      expect(notice).toHaveBeenCalledWith(
        "[Stub Notice]",
        `${section.failure}bad`,
      );
      expect(document.body.textContent).not.toContain("Import successful");
    });

    it("says 'invalid file' when the thrown value is not an Error", async () => {
      const notice = vi.spyOn(console, "debug");
      const fixture = createFixture();
      fixture.plugin[section.importer].mockRejectedValue("oops");
      await pickFile(run(fixture), "{}");
      expect(notice).toHaveBeenCalledWith(
        "[Stub Notice]",
        `${section.failure}invalid file`,
      );
    });

    it("exports and copies through the plugin", () => {
      const fixture = createFixture();
      buttonByText(fixture.containerEl, section.exportLabel).click();
      buttonByLabel(fixture.containerEl, section.copyLabel).click();
      expect(fixture.plugin[section.exporter]).toHaveBeenCalledTimes(1);
      expect(fixture.plugin[section.copier]).toHaveBeenCalledTimes(1);
    });
  });
});

describe("OPML and starred imports", () => {
  it("opens the OPML import modal with the app and plugin", () => {
    const { containerEl, plugin, app } = createFixture();
    buttonByText(containerEl, "Import OPML/XML").click();
    expect(opened.opml).toEqual([[app, plugin], ["open"]]);
  });

  it("exports OPML and copies feeds.opml through the plugin", () => {
    const { containerEl, plugin } = createFixture();
    buttonByText(containerEl, "Export OPML").click();
    buttonByLabel(containerEl, "Copy feeds.opml to clipboard").click();
    expect(plugin.exportOpml).toHaveBeenCalledTimes(1);
    expect(plugin.copyOpmlToClipboard).toHaveBeenCalledTimes(1);
  });

  it("opens the starred import modal with the app and plugin", () => {
    const { containerEl, plugin, app } = createFixture();
    buttonByText(containerEl, "Import starred articles").click();
    expect(opened.starred).toEqual([[app, plugin], ["open"]]);
  });
});

describe("factory reset", () => {
  it("opens the confirmation modal and resets only after it confirms", async () => {
    const { containerEl, plugin, calls } = createFixture();
    const order: string[] = [];
    vi.spyOn(FactoryResetConfirmModal.prototype, "open").mockImplementation(
      () => {
        order.push("open");
      },
    );
    vi.spyOn(
      FactoryResetConfirmModal.prototype,
      "waitForClose",
    ).mockImplementation(() => {
      order.push("waitForClose");
      return Promise.resolve(true);
    });

    buttonByText(containerEl, "Factory reset").click();
    await flushPromises();

    expect(order).toEqual(["open", "waitForClose"]);
    expect(calls).toEqual(["performFactoryReset"]);
    expect(plugin.performFactoryReset).toHaveBeenCalledTimes(1);
  });

  it("does not reset when the modal is dismissed", async () => {
    const { containerEl, plugin } = createFixture();
    vi.spyOn(FactoryResetConfirmModal.prototype, "open").mockImplementation(
      () => {},
    );
    vi.spyOn(
      FactoryResetConfirmModal.prototype,
      "waitForClose",
    ).mockResolvedValue(false);

    buttonByText(containerEl, "Factory reset").click();
    await flushPromises();

    expect(plugin.performFactoryReset).not.toHaveBeenCalled();
  });

  it("explains what is removed and what stays", () => {
    const app = obsidian.App.createMock();
    const modal = new FactoryResetConfirmModal(app);
    modal.onOpen();
    const text = modal.contentEl.textContent ?? "";
    expect(text).toContain("Factory reset?");
    expect(text).toContain("removes your feeds");
    expect(text).toContain("will not be deleted");
    expect(modal.modalEl.classList.contains("rss-dashboard-modal")).toBe(true);
  });

  it("resolves true from the Factory reset button and false from Cancel", async () => {
    const app = obsidian.App.createMock();

    const confirm = new FactoryResetConfirmModal(app);
    const confirmed = confirm.waitForClose();
    confirm.onOpen();
    buttonByText(confirm.contentEl, "Factory reset").click();
    confirm.onClose();
    await expect(confirmed).resolves.toBe(true);

    const cancel = new FactoryResetConfirmModal(app);
    const canceled = cancel.waitForClose();
    cancel.onOpen();
    buttonByText(cancel.contentEl, "Cancel").click();
    cancel.onClose();
    await expect(canceled).resolves.toBe(false);
  });

  it("resolves false when the modal closes without a choice", async () => {
    const modal = new FactoryResetConfirmModal(obsidian.App.createMock());
    const result = modal.waitForClose();
    modal.onOpen();
    modal.onClose();
    await expect(result).resolves.toBe(false);
  });
});
