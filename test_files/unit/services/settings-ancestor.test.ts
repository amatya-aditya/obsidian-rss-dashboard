import { beforeEach, describe, expect, it } from "vitest";
import { App } from "obsidian";
import { SettingsAncestorStore } from "../../../src/services/settings-ancestor";
import { SETTINGS_ANCESTOR_STORAGE_KEY } from "../../../src/utils/settings-loader";

describe("SettingsAncestorStore", () => {
  let app: App;
  let store: SettingsAncestorStore;

  beforeEach(() => {
    app = App.createMock();
    store = new SettingsAncestorStore(app);
  });

  it("has no ancestor before one is recorded", () => {
    expect(store.load()).toBeNull();
  });

  it("returns what a recorded file hashes to", () => {
    store.record({ refreshInterval: 30, feeds: [{ feedId: "a", url: "u" }] });

    const loaded = store.load();

    expect(Object.keys(loaded?.groups ?? {}).sort()).toEqual([
      "feeds",
      "refreshInterval",
    ]);
    expect(Object.keys(loaded?.feeds ?? {})).toHaveLength(1);
  });

  it("does not move an ancestor that exists when it seeds", () => {
    store.record({ refreshInterval: 30 });
    const before = JSON.stringify(store.load());

    store.seedIfMissing({ refreshInterval: 99 });

    expect(JSON.stringify(store.load())).toBe(before);
  });

  it("seeds when there is none", () => {
    store.seedIfMissing({ refreshInterval: 30 });

    expect(store.load()).not.toBeNull();
  });

  it.each([
    ["a string", "nope"],
    ["an array", []],
    ["an object without groups", { feeds: {} }],
    ["groups holding a non-string", { groups: { a: 1 } }],
  ])("reads %s as no ancestor", (_label, value) => {
    app.saveLocalStorage(SETTINGS_ANCESTOR_STORAGE_KEY, value);

    expect(store.load()).toBeNull();
  });

  it("keeps this device's own values when a delivery moves the ancestor (#2237)", () => {
    store.record({ refreshInterval: 30 });
    store.noteOwnWrite({ refreshInterval: 45 });
    store.noteOwnWrite({ refreshInterval: 90 });

    store.record({ refreshInterval: 30, other: true });

    const own = new SettingsAncestorStore(app).load()?.own;
    expect(own?.groups.refreshInterval).toHaveLength(2);
  });

  it("forgets the own values of an entry once a delivery settled it (#2237)", () => {
    store.record({ refreshInterval: 30, other: 1 });
    store.noteOwnWrite({ refreshInterval: 45, other: 2 });

    store.settle(
      { refreshInterval: 45, other: 1 },
      { refreshInterval: 45, other: 2 },
      true,
    );

    expect(Object.keys(store.load()?.own?.groups ?? {})).toEqual(["other"]);
  });

  it("counts a value that stands against the same delivered one (#2237)", () => {
    store.record({ refreshInterval: 30 });
    const times = (): number | undefined =>
      store.load()?.overrides?.groups.refreshInterval?.times;

    store.settle({ refreshInterval: 30 }, { refreshInterval: 45 }, false);
    expect(times()).toBeUndefined();
    store.settle({ refreshInterval: 30 }, { refreshInterval: 45 }, true);
    store.record({ refreshInterval: 30 });
    store.settle({ refreshInterval: 30 }, { refreshInterval: 45 }, true);
    expect(times()).toBe(2);
    store.settle({ refreshInterval: 30 }, { refreshInterval: 60 }, true);
    expect(times()).toBe(1);
    store.settle({ refreshInterval: 60 }, { refreshInterval: 60 }, true);
    expect(times()).toBeUndefined();
  });

  it("stores nothing for a write that changes nothing, or a refresh time (#2237)", () => {
    store.record({ refreshInterval: 30, lastRefreshTimestamp: 1 });

    store.noteOwnWrite({ refreshInterval: 30, lastRefreshTimestamp: 2 });

    expect(store.load()?.own).toBeUndefined();
  });

  it("notes no write before there is an ancestor (#2237)", () => {
    store.noteOwnWrite({ refreshInterval: 45 });

    expect(store.load()).toBeNull();
  });

  it("drops malformed own values but keeps the ancestor (#2237)", () => {
    app.saveLocalStorage(SETTINGS_ANCESTOR_STORAGE_KEY, {
      groups: { a: "h" },
      own: { groups: { a: "not a list" }, feeds: {}, folders: {} },
    });

    expect(store.load()).toEqual({ groups: { a: "h" } });
  });

  it("drops a malformed feeds map but keeps the groups", () => {
    app.saveLocalStorage(SETTINGS_ANCESTOR_STORAGE_KEY, {
      groups: { a: "h" },
      feeds: { x: 1 },
    });

    expect(store.load()).toEqual({ groups: { a: "h" } });
  });
});
