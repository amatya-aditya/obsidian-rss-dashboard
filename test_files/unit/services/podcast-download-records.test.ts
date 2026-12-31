import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import {
  PODCAST_DOWNLOAD_RECORDS_KEY,
  PodcastDownloadRecordStore,
} from "../../../src/services/podcast-download-records";

const firstPath = "RSS Dashboard/Saved podcasts/Example Show/a.mp3";
const secondPath = "RSS Dashboard/Saved podcasts/Example Show/b.mp3";

function storeFor(
  app: App,
  now: () => number = () => 1_767_000_000_000,
): PodcastDownloadRecordStore {
  return new PodcastDownloadRecordStore(app, now);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("podcast download records", () => {
  it("records when this device finished a download and keeps it across instances", () => {
    const app = App.createMock();
    const store = storeFor(app);

    expect(store.getDownloadedAt(firstPath)).toBeNull();
    expect(store.record(firstPath)).toBe(1_767_000_000_000);

    expect(store.getDownloadedAt(firstPath)).toBe(1_767_000_000_000);
    expect(storeFor(app).getDownloadedAt(firstPath)).toBe(1_767_000_000_000);
  });

  it("keeps one record per file and can forget a single file", () => {
    const app = App.createMock();
    let clock = 1_700_000_000_000;
    const store = storeFor(app, () => clock);

    store.record(firstPath);
    clock += 1000;
    store.record(secondPath);
    expect(store.getDownloadedAt(secondPath)).toBe(1_700_000_001_000);

    store.forget(firstPath);

    expect(store.getDownloadedAt(firstPath)).toBeNull();
    expect(store.getDownloadedAt(secondPath)).toBe(1_700_000_001_000);
    expect(storeFor(app).getDownloadedAt(firstPath)).toBeNull();
  });

  it("forgets a batch of files and tolerates unknown paths", () => {
    const app = App.createMock();
    const store = storeFor(app);
    store.record(firstPath);
    store.record(secondPath);

    store.forgetMany([firstPath, secondPath, "Shows/unknown.mp3"]);

    expect(store.getDownloadedAt(firstPath)).toBeNull();
    expect(store.getDownloadedAt(secondPath)).toBeNull();
  });

  it("matches a file however its path was written", () => {
    const app = App.createMock();
    const store = storeFor(app);

    store.record("/RSS Dashboard//Saved podcasts/Example Show/a.mp3");

    expect(store.getDownloadedAt(firstPath)).toBe(1_767_000_000_000);
  });

  it("ignores a stored value it cannot read instead of throwing", () => {
    for (const stored of [
      "not a record",
      null,
      42,
      { version: 99, entries: { [firstPath]: 5 } },
      { version: 1, entries: "nope" },
      { version: 1, entries: { [firstPath]: "yesterday" } },
    ]) {
      const app = App.createMock();
      app.saveLocalStorage(PODCAST_DOWNLOAD_RECORDS_KEY, stored);

      const store = storeFor(app);

      expect(store.getDownloadedAt(firstPath)).toBeNull();
    }
  });

  it("never invents a record for a file it has not seen downloaded here", () => {
    const app = App.createMock();
    const store = storeFor(app);

    expect(store.getDownloadedAt(secondPath)).toBeNull();
    expect(
      app.loadLocalStorage(PODCAST_DOWNLOAD_RECORDS_KEY) ?? null,
    ).toBeNull();
  });
});
