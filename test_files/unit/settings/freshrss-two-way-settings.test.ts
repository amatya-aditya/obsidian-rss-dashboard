import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, Setting } from "obsidian";
import type { SettingDefinitionRender } from "obsidian";
import type { FreshRssFirstExchangePlan } from "../../../src/services/freshrss-article-state-exchange";
import type { FreshRssTwoWayComparison } from "../../../src/services/freshrss-connection-setup";
import { createTwoWayRow } from "../../../src/settings/freshrss-two-way-settings";
import type { FreshRssConnectionStatus } from "../../../src/types/types";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

const scope = { endpoint: "https://reader.test", remoteUserId: "reader" };
const plan: FreshRssFirstExchangePlan = {
  serverReadCount: 12,
  serverStarredCount: 1,
  localReadCount: 0,
  localStarredCount: 0,
  changes: [],
  seen: new Map(),
};

type Owner = Parameters<typeof createTwoWayRow>[0];

function mount(
  options: { status?: FreshRssConnectionStatus; isOn?: boolean } = {},
) {
  const settings: Owner["settings"] = {
    freshRss: {
      endpoint: scope.endpoint,
      credentialReference: "secret",
      status: options.status ?? "connected",
    },
    ...(options.isOn ? { freshRssTwoWay: { ...scope, enabledAt: 1 } } : {}),
  };
  const owner = {
    app: new App(),
    settings,
    isStorageWriteBlocked: false,
    isMultiFeedRefreshActive: false,
    compareFreshRssTwoWay: vi.fn(
      async (): Promise<FreshRssTwoWayComparison> => ({
        outcome: "compared",
        scope,
        plan,
      }),
    ),
    enableFreshRssTwoWay: vi.fn(async () => {
      settings.freshRssTwoWay = { ...scope, enabledAt: 1 };
    }),
    disableFreshRssTwoWay: vi.fn(async () => {
      delete settings.freshRssTwoWay;
    }),
  };
  const host = document.body.createDiv();
  (createTwoWayRow(owner) as SettingDefinitionRender).render(
    new Setting(host),
    {} as never,
  );
  const toggle = host.querySelector<HTMLInputElement>("input")!;
  const label = toggle.closest(".checkbox-container")!;
  const isShownOn = () => label.classList.contains("is-enabled");
  const isBusy = () => label.classList.contains("is-disabled");
  const flip = () => {
    toggle.checked = !isShownOn();
    toggle.dispatchEvent(new Event("change"));
  };
  return { owner, host, flip, isShownOn, isBusy };
}

async function dialogButton(label: string): Promise<HTMLButtonElement> {
  return vi.waitFor(() => {
    const button = [...document.querySelectorAll("button")].find(
      (candidate) => candidate.textContent === label,
    );
    if (!button) throw new Error(`No ${label} button`);
    return button;
  });
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
});
afterEach(() => document.body.empty());

describe("two-way FreshRSS setting", () => {
  it("shows what changes on each side, and turns on after confirmation", async () => {
    const f = mount();
    f.flip();
    const confirm = await dialogButton("Turn on");
    expect(document.body.textContent).toContain(
      "In FreshRSS: 12 articles become read, 1 article becomes starred.",
    );
    expect(document.body.textContent).toContain(
      "In this vault: nothing changes.",
    );
    expect(f.owner.enableFreshRssTwoWay).not.toHaveBeenCalled();

    confirm.click();
    await vi.waitFor(() =>
      expect(f.owner.enableFreshRssTwoWay).toHaveBeenCalledOnce(),
    );
    await vi.waitFor(() => expect(f.isBusy()).toBe(false));
    expect(f.isShownOn()).toBe(true);
  });

  it("stays off after Cancel", async () => {
    const f = mount();
    f.flip();
    (await dialogButton("Cancel")).click();

    await vi.waitFor(() => expect(f.isShownOn()).toBe(false));
    expect(f.owner.enableFreshRssTwoWay).not.toHaveBeenCalled();
  });

  it("asks for a tested connection first", async () => {
    const f = mount({ status: "test-required" });
    f.flip();
    await vi.waitFor(() =>
      expect(f.host.textContent).toContain("Test the connection first."),
    );
    expect(f.owner.compareFreshRssTwoWay).not.toHaveBeenCalled();
    expect(f.isShownOn()).toBe(false);
  });

  it("explains a comparison that failed", async () => {
    const f = mount();
    f.owner.compareFreshRssTwoWay.mockResolvedValue({
      outcome: "server-unavailable",
    });
    f.flip();
    await vi.waitFor(() =>
      expect(f.host.textContent).toContain("Nothing was changed."),
    );
    expect(f.isShownOn()).toBe(false);
  });

  it("asks for a first refresh when no article is linked yet", async () => {
    const f = mount();
    f.owner.compareFreshRssTwoWay.mockResolvedValue({ outcome: "not-pulled" });
    f.flip();
    await vi.waitFor(() =>
      expect(f.host.textContent).toContain("Refresh the dashboard first"),
    );
    expect(f.isShownOn()).toBe(false);
    expect(f.owner.enableFreshRssTwoWay).not.toHaveBeenCalled();
  });

  it("does not turn on when a refresh started behind the dialog", async () => {
    const f = mount();
    f.flip();
    const confirm = await dialogButton("Turn on");
    f.owner.isMultiFeedRefreshActive = true;
    confirm.click();
    await vi.waitFor(() =>
      expect(f.host.textContent).toContain("Wait for the current refresh"),
    );
    expect(f.owner.enableFreshRssTwoWay).not.toHaveBeenCalled();
  });

  it("turns off without a question", async () => {
    const f = mount({ isOn: true });
    f.flip();
    await vi.waitFor(() =>
      expect(f.owner.disableFreshRssTwoWay).toHaveBeenCalledOnce(),
    );
    await vi.waitFor(() => expect(f.isShownOn()).toBe(false));
  });

  it("does not turn off while a refresh is sending changes", async () => {
    const f = mount({ isOn: true });
    f.owner.isMultiFeedRefreshActive = true;
    f.flip();
    await vi.waitFor(() =>
      expect(f.host.textContent).toContain("Wait for the current refresh"),
    );
    expect(f.owner.disableFreshRssTwoWay).not.toHaveBeenCalled();
    expect(f.isShownOn()).toBe(true);
  });
});
