import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Setting } from "obsidian";
import type { SettingDefinitionRender } from "obsidian";
import { createFreshRssSettingsPage } from "../../../src/settings/freshrss-settings";
import type {
  FreshRssConnectionStatus,
  FreshRssSettings,
} from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

vi.mock("obsidian", async (importOriginal) => {
  const original = await importOriginal<typeof import("obsidian")>();
  return {
    ...original,
    SecretComponent: class {
      private input: HTMLInputElement;
      constructor(_app: unknown, container: HTMLElement) {
        this.input = container.createEl("input", { type: "text" });
        this.input.setAttribute("aria-label", "SecretStorage reference");
      }
      setValue(value: string) {
        this.input.value = value;
        return this;
      }
      onChange(callback: (value: string | null) => void) {
        this.input.addEventListener("input", () =>
          callback(this.input.value || null),
        );
        return this;
      }
    },
  };
});

let pendingCleanup: Array<() => void> = [];

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
});
afterEach(() => {
  for (const cleanup of pendingCleanup) cleanup();
  pendingCleanup = [];
  document.body.empty();
  vi.restoreAllMocks();
});

function fixture(freshRss?: FreshRssSettings) {
  const plugin = {
    app: {},
    settings: { freshRss },
    isStagedArrivalReadOnly: false,
    saveFreshRssConfiguration: vi.fn(async () => {}),
    testFreshRssConnection: vi.fn<() => Promise<FreshRssConnectionStatus>>(
      async () => "connected",
    ),
  };
  const page = createFreshRssSettingsPage(
    plugin as unknown as Parameters<typeof createFreshRssSettingsPage>[0],
  );
  const host = document.body.createDiv();
  const rows = page.items as SettingDefinitionRender[];
  const cleanups = rows.map((row) =>
    row.render(new Setting(host), {} as never),
  );
  pendingCleanup.push(
    ...cleanups.filter(
      (cleanup): cleanup is () => void => typeof cleanup === "function",
    ),
  );
  const inputs = host.querySelectorAll<HTMLInputElement>("input");
  const button = host.querySelector<HTMLButtonElement>("button");
  if (!button) throw new Error("Missing Test connection button");
  return { plugin, page, host, inputs, button, cleanups };
}

describe("FreshRSS settings", () => {
  it("provides searchable setup, connection and pull status without a pull button", () => {
    const f = fixture();
    expect(f.page.name).toBe("FreshRSS");
    expect(
      (f.page.items ?? []).map((row) => ("name" in row ? row.name : "")),
    ).toEqual([
      "FreshRSS endpoint",
      "SecretStorage reference",
      "Test connection",
      "FreshRSS pull status",
    ]);
    expect(f.host.textContent).toContain("Last successful pull: none recorded");
    expect(f.host.textContent).not.toContain("Pull now");
  });

  it("saves the endpoint and reference before testing, then shows the result", async () => {
    const f = fixture();
    f.inputs[0].value = "https://example.test/api/greader.php";
    f.inputs[0].dispatchEvent(new Event("input"));
    f.inputs[1].value = "test-reference";
    f.inputs[1].dispatchEvent(new Event("input"));
    f.button.click();
    await vi.waitFor(() => expect(f.host.textContent).toContain("Connected"));
    expect(f.plugin.saveFreshRssConfiguration).toHaveBeenCalledWith(
      "https://example.test/api/greader.php",
      "test-reference",
    );
    expect(f.plugin.testFreshRssConnection).toHaveBeenCalledOnce();
  });

  it("shows an actionable error if configuration cannot be saved", async () => {
    const f = fixture();
    f.plugin.saveFreshRssConfiguration.mockRejectedValueOnce(
      new Error("invalid"),
    );
    f.button.click();
    await vi.waitFor(() =>
      expect(f.host.textContent).toContain("Check the endpoint"),
    );
    expect(f.plugin.testFreshRssConnection).not.toHaveBeenCalled();
  });

  it("retains the saved pull history when testing an unchanged connection", async () => {
    const freshRss: FreshRssSettings = {
      endpoint: "https://example.test/api/greader.php",
      credentialReference: "test-reference",
      status: "connected",
      lastSuccessfulPullAt: 123456,
    };
    const f = fixture(freshRss);
    f.button.click();
    await vi.waitFor(() =>
      expect(f.plugin.testFreshRssConnection).toHaveBeenCalledOnce(),
    );
    expect(f.plugin.saveFreshRssConfiguration).not.toHaveBeenCalled();
    expect(freshRss.lastSuccessfulPullAt).toBe(123456);
  });

  it("retains pull history when the endpoint changes only by a trailing slash", async () => {
    const freshRss: FreshRssSettings = {
      endpoint: "https://example.test/api/greader.php",
      credentialReference: "test-reference",
      status: "connected",
      lastSuccessfulPullAt: 123456,
    };
    const f = fixture(freshRss);
    f.inputs[0].value = `${freshRss.endpoint}/`;
    f.inputs[0].dispatchEvent(new Event("input"));
    f.button.click();
    await vi.waitFor(() =>
      expect(f.plugin.testFreshRssConnection).toHaveBeenCalledOnce(),
    );
    expect(f.plugin.saveFreshRssConfiguration).not.toHaveBeenCalled();
    expect(freshRss.lastSuccessfulPullAt).toBe(123456);
  });

  it("shows recovery guidance when the latest pull has no recorded success", () => {
    const f = fixture({
      endpoint: "https://example.test/api/greader.php",
      credentialReference: "test-reference",
      status: "connected",
      lastPullAttemptAt: 200,
      lastSuccessfulPullAt: 100,
    });
    expect(f.host.textContent).toContain(
      "The latest attempt has no recorded success",
    );
    expect(f.host.textContent).toContain(
      "refresh again to continue or check the server",
    );
  });

  it("updates pull status while the page stays open and stops updating on teardown", () => {
    vi.useFakeTimers();
    try {
      const freshRss: FreshRssSettings = {
        endpoint: "https://example.test/api/greader.php",
        credentialReference: "test-reference",
        status: "connected",
      };
      const f = fixture(freshRss);
      freshRss.lastPullAttemptAt = 200;
      vi.advanceTimersByTime(1500);
      expect(f.host.textContent).toContain(
        "The latest attempt has no recorded success",
      );
      for (const cleanup of f.cleanups)
        if (typeof cleanup === "function") cleanup();
      freshRss.lastSuccessfulPullAt = 300;
      vi.advanceTimersByTime(1500);
      expect(f.host.textContent).toContain(
        "The latest attempt has no recorded success",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows an actionable result when a selected secret is unavailable", async () => {
    const f = fixture();
    f.plugin.testFreshRssConnection.mockResolvedValueOnce("secret-unavailable");
    f.button.click();
    await vi.waitFor(() =>
      expect(f.host.textContent).toContain(
        "The selected secret is unavailable",
      ),
    );
    expect(f.host.textContent).toContain(
      "Select a valid SecretStorage reference",
    );
  });

  it("keeps unsaved edits visible when an earlier connection test finishes", async () => {
    const f = fixture();
    let finish: ((status: "connected") => void) | undefined;
    f.plugin.testFreshRssConnection.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    f.button.click();
    await vi.waitFor(() =>
      expect(f.plugin.testFreshRssConnection).toHaveBeenCalledOnce(),
    );
    f.inputs[0].value = "https://changed.example/api/greader.php";
    f.inputs[0].dispatchEvent(new Event("input"));
    finish?.("connected");
    await vi.waitFor(() =>
      expect(f.host.textContent).toContain("Changes are not saved"),
    );
  });
});
