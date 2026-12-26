/**
 * @vitest-environment jsdom
 * A bundle import that replaces the feeds while a refresh is running (#2284).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Feed } from "../../../src/types/types";
import { FeedParser } from "../../../src/services/feed-parser";
import { type Device, startDevice } from "./two-device-sync";

interface ImportAccess {
  settingsImportApplier: {
    applyPortableDataBundleImport(bundle: unknown): Promise<void>;
    applyFeedBundleImport(bundle: unknown): Promise<void>;
  };
}

describe("importing a bundle during a refresh (#2284)", () => {
  let device: Device;

  beforeEach(async () => {
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    device = await startDevice();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function stars(): boolean[] {
    return device.plugin.settings.feeds.flatMap((feed) =>
      feed.items.map((item) => Boolean(item.starred)),
    );
  }

  async function setStars(starred: boolean): Promise<void> {
    for (const feed of device.plugin.settings.feeds) {
      for (const item of feed.items) item.starred = starred;
    }
    await device.plugin.saveSettings();
  }

  it.each([
    [
      "portable data bundle",
      () => device.plugin.getPortableDataBundle(),
      "applyPortableDataBundleImport",
    ],
    [
      "feed bundle",
      () => device.plugin.getFeedBundle(),
      "applyFeedBundleImport",
    ],
  ] as const)(
    "keeps the restored articles of a %s",
    async (_name, exportBundle, applyImport) => {
      await setStars(true);
      const starred = stars();
      expect(starred).toContain(true);
      const bundle: unknown = JSON.parse(JSON.stringify(exportBundle()));
      await setStars(false);

      const releases: (() => void)[] = [];
      const refreshFeed = vi
        .spyOn(FeedParser.prototype, "refreshFeed")
        .mockImplementation(
          (feed: Feed) =>
            new Promise((resolve) => {
              const items = feed.items.map((item) => ({ ...item }));
              releases.push(() => resolve({ ...feed, items }));
            }),
        );
      const refresh = device.plugin.refreshFeeds();
      await vi.waitFor(() => expect(refreshFeed).toHaveBeenCalled());

      const { settingsImportApplier } =
        device.plugin as unknown as ImportAccess;
      await settingsImportApplier[applyImport](bundle);
      for (const release of releases) release();
      await refresh;

      expect(stars()).toEqual(starred);
      device = await startDevice(undefined, device);
      expect(stars()).toEqual(starred);
    },
  );
});
