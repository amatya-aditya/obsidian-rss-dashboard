import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Setting } from "obsidian";
import type { SettingDefinitionRender } from "obsidian";
import { createFreshRssSettingsPage } from "../../../src/settings/freshrss-settings";
import { RssDashboardSettingTab } from "../../../src/settings/settings-tab";
import type RssDashboardPlugin from "../../../main";
import { DEFAULT_SETTINGS } from "../../../src/types/types";
import type {
  FreshRssConnectionStatus,
  FreshRssSettings,
} from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

let pendingCleanup: Array<() => void> = [];

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
});
afterEach(() => {
  for (const cleanup of pendingCleanup) cleanup();
  pendingCleanup = [];
  document.body.empty();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function findButton(host: HTMLElement, text: string) {
  return Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
    (button) => button.textContent === text,
  );
}

function mount(page: ReturnType<typeof createFreshRssSettingsPage>) {
  const host = document.body.createDiv();
  const rows = page.items as SettingDefinitionRender[];
  const cleanups = rows.map((row) =>
    row.render(new Setting(host), {} as never),
  );
  const cleanup = () => {
    for (const fn of cleanups) if (typeof fn === "function") fn();
  };
  pendingCleanup.push(cleanup);
  const inputs = host.querySelectorAll<HTMLInputElement>("input");
  const button = findButton(host, "Test connection");
  if (!button) throw new Error("Missing Test connection button");
  return { host, inputs, button, cleanups, cleanup };
}

function fixture(
  freshRss?: FreshRssSettings,
  state: {
    isStorageWriteBlocked?: boolean;
    isReadOnlyStorage?: boolean;
    isMultiFeedRefreshActive?: boolean;
  } = {},
) {
  const plugin = {
    app: {},
    settings: { freshRss },
    isStorageWriteBlocked: state.isStorageWriteBlocked ?? false,
    isReadOnlyStorage: state.isReadOnlyStorage ?? false,
    isMultiFeedRefreshActive: state.isMultiFeedRefreshActive ?? false,
    saveFreshRssConfiguration: vi.fn(async () => {}),
    testFreshRssConnection: vi.fn<() => Promise<FreshRssConnectionStatus>>(
      async () => "connected",
    ),
  };
  const page = createFreshRssSettingsPage(
    plugin as unknown as Parameters<typeof createFreshRssSettingsPage>[0],
  );
  return { plugin, page, ...mount(page) };
}

function type(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event("input"));
}

describe("FreshRSS settings", () => {
  it("copies an empty credentials template, even when a secret is linked", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const f = fixture({
      endpoint: "https://reader.example.test/greader.php",
      credentialReference: "my-secret",
      status: "connected",
    });

    findButton(f.host, "Copy template")?.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledOnce());

    expect(JSON.parse(writeText.mock.calls[0][0])).toEqual({
      username: "",
      apiPassword: "",
    });
    expect(f.plugin.saveFreshRssConfiguration).not.toHaveBeenCalled();
  });

  it("offers no template while the vault cannot be written", () => {
    const f = fixture(undefined, { isStorageWriteBlocked: true });

    expect(findButton(f.host, "Copy template")).toBeUndefined();
  });

  it("provides searchable setup, connection and pull status without a pull button", () => {
    const f = fixture();
    expect(f.page.name).toBe("FreshRSS");
    expect(
      (f.page.items ?? []).map((row) => ("name" in row ? row.name : "")),
    ).toEqual([
      "FreshRSS setup guide",
      "FreshRSS endpoint",
      "SecretStorage reference",
      "Test connection",
      "FreshRSS pull status",
      "Sync read and starred articles in both directions",
    ]);
    expect(f.host.textContent).toContain("Last successful pull: none recorded");
    expect(f.host.textContent).not.toContain("Pull now");
  });

  it("links to the setup guide, even while the connection is locked", () => {
    const f = fixture(undefined, { isStorageWriteBlocked: true });
    const link = f.host.querySelector("a");
    expect(link?.textContent).toBe("Open the guide");
    expect(link?.getAttribute("href")).toBe(
      "https://github.com/amatya-aditya/obsidian-rss-dashboard/blob/master/docs/user/freshrss-guide.md",
    );
  });

  it("asks for a URL keyboard without autocorrect on the endpoint input", () => {
    const f = fixture();
    const input = f.inputs[0];
    expect(input.type).toBe("text");
    expect(input.getAttribute("inputmode")).toBe("url");
    expect(input.getAttribute("spellcheck")).toBe("false");
    expect(input.getAttribute("autocapitalize")).toBe("off");
    expect(input.getAttribute("autocorrect")).toBe("off");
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

  it("shows a save error, not raw exception text, if configuration cannot be saved", async () => {
    const f = fixture();
    f.plugin.saveFreshRssConfiguration.mockRejectedValueOnce(
      new Error("raw-exception-detail"),
    );
    f.button.click();
    await vi.waitFor(() =>
      expect(f.host.textContent).toContain(
        "The connection settings could not be saved. Check vault storage and test again.",
      ),
    );
    expect(f.host.textContent).not.toContain("raw-exception-detail");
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

  it("shows a recovered connection after a failed test while the page stays open", async () => {
    vi.useFakeTimers();
    try {
      const freshRss: FreshRssSettings = {
        endpoint: "https://example.test/api/greader.php",
        credentialReference: "test-reference",
        status: "connected",
      };
      const f = fixture(freshRss);
      f.plugin.testFreshRssConnection.mockImplementationOnce(async () => {
        freshRss.status = "server-unavailable";
        return freshRss.status;
      });
      f.button.click();
      await vi.advanceTimersByTimeAsync(1000);
      expect(f.host.textContent).toContain("FreshRSS could not be reached");

      freshRss.status = "connected";
      await vi.advanceTimersByTimeAsync(1000);

      expect(f.host.textContent).not.toContain("FreshRSS could not be reached");
      expect(f.host.textContent).toContain("Connected");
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

  it("is registered as a page by the settings tab definitions", () => {
    const plugin = {
      app: { vault: { configDir: ".obsidian" } },
      manifest: { id: "rss-dashboard", version: "1.0.0" },
      settings: structuredClone(DEFAULT_SETTINGS),
      isStorageWriteBlocked: false,
      isMultiFeedRefreshActive: false,
    } as unknown as RssDashboardPlugin;
    const tab = new RssDashboardSettingTab(plugin.app, plugin);
    const page = tab
      .getSettingDefinitions()
      .find(
        (item) =>
          "type" in item && item.type === "page" && item.name === "FreshRSS",
      );
    expect(page).toBeDefined();
  });

  it("explains secrets that are not a username and apiPassword object", async () => {
    const f = fixture();
    f.plugin.testFreshRssConnection.mockResolvedValueOnce("secret-invalid");
    f.button.click();
    await vi.waitFor(() =>
      expect(f.host.textContent).toContain(
        "The selected secret must be a JSON object with username and apiPassword fields.",
      ),
    );
  });

  it("explains a local storage failure after FreshRSS accepted the connection", async () => {
    const f = fixture();
    f.plugin.testFreshRssConnection.mockResolvedValueOnce("storage-failed");
    f.button.click();
    await vi.waitFor(() =>
      expect(f.host.textContent).toContain(
        "FreshRSS accepted the connection, but the vault could not save it. Check vault storage and test again.",
      ),
    );
  });

  it("shows an invalid endpoint separately from a failed save", async () => {
    const f = fixture();
    type(f.inputs[0], "not a url");
    f.button.click();
    await vi.waitFor(() =>
      expect(f.host.textContent).toContain(
        "Enter a valid FreshRSS API endpoint, then test again.",
      ),
    );
    expect(f.host.textContent).not.toContain("could not be saved");
    expect(f.plugin.saveFreshRssConfiguration).not.toHaveBeenCalled();
    expect(f.plugin.testFreshRssConnection).not.toHaveBeenCalled();
  });

  describe("read-only storage", () => {
    it("disables editing and testing when writes are blocked at render", () => {
      const f = fixture(undefined, { isStorageWriteBlocked: true });
      expect(f.button.disabled).toBe(true);
      expect(f.inputs[0].disabled).toBe(true);
      expect(f.inputs).toHaveLength(2);
      expect(f.inputs[1].closest(".is-disabled")).not.toBeNull();
    });

    it("does not save or test if writes become blocked before the click", async () => {
      const f = fixture();
      f.plugin.isStorageWriteBlocked = true;
      f.button.click();
      await Promise.resolve();
      expect(f.plugin.saveFreshRssConfiguration).not.toHaveBeenCalled();
      expect(f.plugin.testFreshRssConnection).not.toHaveBeenCalled();
    });
  });

  describe("explaining read-only storage", () => {
    const connected: FreshRssSettings = {
      endpoint: "https://example.test/api/greader.php",
      credentialReference: "test-reference",
      status: "connected",
    };

    it("points to migration when the storage mode is read-only", () => {
      const f = fixture(connected, {
        isStorageWriteBlocked: true,
        isReadOnlyStorage: true,
      });
      expect(f.host.textContent).toContain(
        "This vault's storage is read-only. Migrate to shard storage v2 in Storage settings to change the connection.",
      );
      expect(f.host.textContent).not.toContain("Connected.");
    });

    it("asks the user to wait while synced files arrive", () => {
      const f = fixture(connected, { isStorageWriteBlocked: true });
      expect(f.host.textContent).toContain(
        "This vault is read-only while shard storage v2 files arrive. Change the connection after they arrive.",
      );
      expect(f.host.textContent).not.toContain("Connected.");
    });

    it("explains a click that storage blocked after the page opened", () => {
      const f = fixture(connected);
      f.plugin.isStorageWriteBlocked = true;
      f.button.click();
      expect(f.host.textContent).toContain("This vault is read-only");
    });
  });

  describe("while a feed operation is running", () => {
    it("drops the wait message once the refresh ends", () => {
      vi.useFakeTimers();
      try {
        const f = fixture(
          {
            endpoint: "https://example.test/api/greader.php",
            credentialReference: "test-reference",
            status: "connected",
          },
          { isMultiFeedRefreshActive: true },
        );
        f.button.click();
        vi.advanceTimersByTime(1500);
        expect(f.host.textContent).toContain("Wait for the current refresh");
        f.plugin.isMultiFeedRefreshActive = false;
        vi.advanceTimersByTime(1500);
        expect(f.host.textContent).not.toContain(
          "Wait for the current refresh",
        );
        expect(f.host.textContent).toContain("Connected.");
      } finally {
        vi.useRealTimers();
      }
    });

    it("returns to the unsaved-changes message when edits are pending", () => {
      vi.useFakeTimers();
      try {
        const f = fixture(undefined, { isMultiFeedRefreshActive: true });
        type(f.inputs[0], "https://example.test/api/greader.php");
        f.button.click();
        f.plugin.isMultiFeedRefreshActive = false;
        vi.advanceTimersByTime(1500);
        expect(f.host.textContent).toContain("Changes are not saved");
        expect(f.host.textContent).not.toContain(
          "Wait for the current refresh",
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not show an old wait message when the page is opened again", () => {
      const f = fixture(undefined, { isMultiFeedRefreshActive: true });
      type(f.inputs[0], "https://example.test/api/greader.php");
      f.button.click();
      f.cleanup();
      f.plugin.isMultiFeedRefreshActive = false;
      const again = mount(f.page);
      expect(again.host.textContent).toContain("Changes are not saved");
    });

    it("neither saves nor tests, and asks the user to wait", async () => {
      const f = fixture(undefined, { isMultiFeedRefreshActive: true });
      type(f.inputs[0], "https://example.test/api/greader.php");
      f.button.click();
      await vi.waitFor(() =>
        expect(f.host.textContent).toContain(
          "Wait for the current refresh to finish, then test the connection.",
        ),
      );
      expect(f.plugin.saveFreshRssConfiguration).not.toHaveBeenCalled();
      expect(f.plugin.testFreshRssConnection).not.toHaveBeenCalled();
      expect(f.button.disabled).toBe(false);
    });

    it("tests normally once the operation has finished", async () => {
      const f = fixture(undefined, { isMultiFeedRefreshActive: true });
      f.button.click();
      f.plugin.isMultiFeedRefreshActive = false;
      f.button.click();
      await vi.waitFor(() => expect(f.host.textContent).toContain("Connected"));
      expect(f.plugin.testFreshRssConnection).toHaveBeenCalledOnce();
    });
  });

  describe("busy feedback", () => {
    function pendingTest(f: ReturnType<typeof fixture>) {
      let finish: (status: FreshRssConnectionStatus) => void = () => {};
      let fail: (error: Error) => void = () => {};
      f.plugin.testFreshRssConnection.mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            finish = resolve;
            fail = reject;
          }),
      );
      return {
        finish: (s: FreshRssConnectionStatus) => finish(s),
        fail: (e: Error) => fail(e),
      };
    }

    it("disables the button during a test and re-enables it afterwards", async () => {
      const f = fixture();
      const pending = pendingTest(f);
      f.button.click();
      await vi.waitFor(() => expect(f.button.disabled).toBe(true));
      pending.finish("connected");
      await vi.waitFor(() => expect(f.button.disabled).toBe(false));
    });

    it("re-enables the button when the test fails", async () => {
      const f = fixture();
      const pending = pendingTest(f);
      f.button.click();
      await vi.waitFor(() => expect(f.button.disabled).toBe(true));
      pending.fail(new Error("boom"));
      await vi.waitFor(() => expect(f.button.disabled).toBe(false));
    });

    it("keeps the button disabled if storage became read-only during the test", async () => {
      const f = fixture();
      const pending = pendingTest(f);
      f.button.click();
      await vi.waitFor(() => expect(f.button.disabled).toBe(true));
      f.plugin.isStorageWriteBlocked = true;
      pending.finish("connected");
      await vi.waitFor(() => expect(f.host.textContent).toContain("Connected"));
      expect(f.button.disabled).toBe(true);
    });

    it("does not touch a button whose row was cleaned up", async () => {
      const f = fixture();
      const pending = pendingTest(f);
      f.button.click();
      await vi.waitFor(() => expect(f.button.disabled).toBe(true));
      f.cleanup();
      pending.finish("connected");
      await Promise.resolve();
      await Promise.resolve();
      expect(f.button.disabled).toBe(true);
    });
  });

  describe("rendering the page again", () => {
    const saved: FreshRssSettings = {
      endpoint: "https://one.example.test/api/greader.php",
      credentialReference: "ref-one",
      status: "connected",
    };

    it("shows the endpoint, reference and status now in settings", () => {
      const f = fixture({ ...saved });
      f.cleanup();
      f.plugin.settings.freshRss = {
        endpoint: "https://two.example.test/api/greader.php",
        credentialReference: "ref-two",
        status: "secret-invalid",
      };
      const again = mount(f.page);
      expect(again.inputs[0].value).toBe(
        "https://two.example.test/api/greader.php",
      );
      expect(again.inputs[1].value).toBe("ref-two");
      expect(again.host.textContent).toContain(
        "The selected secret must be a JSON object",
      );
    });

    it("keeps unsaved edits instead of the settings values", () => {
      const f = fixture({ ...saved });
      type(f.inputs[0], "https://typed.example.test/api/greader.php");
      f.cleanup();
      f.plugin.settings.freshRss = {
        endpoint: "https://two.example.test/api/greader.php",
        credentialReference: "ref-two",
        status: "connected",
      };
      const again = mount(f.page);
      expect(again.inputs[0].value).toBe(
        "https://typed.example.test/api/greader.php",
      );
      expect(again.host.textContent).toContain("Changes are not saved");
    });
  });
});
