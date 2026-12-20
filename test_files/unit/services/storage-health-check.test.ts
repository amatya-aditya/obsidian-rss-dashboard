import { describe, expect, it, vi } from "vitest";
import {
  checkShardStorage,
  type StorageHealthSource,
} from "../../../src/services/storage-health-check";
import type { Feed } from "../../../src/types/types";

const UUID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const FALLBACK_ID = "feed-1700000000000-a1b2c3d4";

function feed(feedId: string, title = feedId): Feed {
  return { feedId, title, url: `https://example.com/${feedId}` } as Feed;
}

/** `listings` are consumed one per comparison; the last one repeats. */
function source(
  feeds: Feed[],
  listings: Array<string[] | null>,
  overrides: Partial<StorageHealthSource> = {},
) {
  let call = -1;
  const current = () => listings[Math.min(call, listings.length - 1)];
  const adapter = {
    exists: vi.fn(async () => {
      call += 1;
      return current() !== null;
    }),
    list: vi.fn(async (folder: string) => ({
      files: (current() ?? []).map((name) => `${folder}/${name}`),
      folders: [`${folder}/nested.json`],
    })),
  };
  const wait = vi.fn(async () => {});
  return {
    adapter,
    wait,
    getSettings: () => ({
      storageMode: "vault-shards-v2" as const,
      storageFolder: "RSS/feeds",
      feeds,
    }),
    getUnavailableReason: () => null,
    ...overrides,
  };
}

async function report(input: StorageHealthSource) {
  const result = await checkShardStorage(input);
  if (result.kind !== "report") throw new Error(result.reason);
  return result;
}

describe("checkShardStorage()", () => {
  it("matches exact filenames, including imported IDs", async () => {
    const input = source(
      [feed(UUID), feed("Imported ID")],
      [[`${UUID}.json`, "Imported ID.json"]],
    );

    const result = await report(input);

    expect(result.matched).toEqual([
      `RSS/feeds/${UUID}.json`,
      "RSS/feeds/Imported ID.json",
    ]);
    expect(result.missing).toEqual([]);
    expect(input.wait).not.toHaveBeenCalled();
  });

  it("treats a different case as a different file", async () => {
    const result = await report(source([feed("abc")], [["ABC.json"]]));

    expect(result.missing).toEqual([
      { feedName: "abc", path: "RSS/feeds/abc.json" },
    ]);
    expect(result.other).toEqual(["RSS/feeds/ABC.json"]);
  });

  it("separates possible orphans from other files and ignores metadata", async () => {
    const result = await report(
      source(
        [],
        [
          [
            `${UUID}.json`,
            `${FALLBACK_ID}.json`,
            `${UUID}.sync-conflict.json`,
            "notes.json",
            "data.json",
            "user-state.json",
            "user-state.json.tmp",
            ".rss-dashboard-v2-migration.json",
            "freshrss-state.json",
            "freshrss-state.quarantine-1700000000000-2.json",
            "readme.md",
          ],
        ],
      ),
    );

    expect(result.orphans).toEqual([
      `RSS/feeds/${UUID}.json`,
      `RSS/feeds/${FALLBACK_ID}.json`,
    ]);
    expect(result.other).toEqual([
      `RSS/feeds/${UUID}.sync-conflict.json`,
      "RSS/feeds/notes.json",
    ]);
  });

  it("drops mismatches that clear before the second comparison", async () => {
    const input = source(
      [feed("a")],
      [
        [`${UUID}.json`, "late.json"],
        ["a.json", "late.json"],
      ],
    );

    const result = await report(input);

    expect(input.wait).toHaveBeenCalledOnce();
    expect(result.matched).toEqual(["RSS/feeds/a.json"]);
    expect(result.missing).toEqual([]);
    expect(result.orphans).toEqual([]);
    expect(result.other).toEqual(["RSS/feeds/late.json"]);
  });

  it("reports a missing folder only when feeds exist", async () => {
    const withFeeds = await report(source([feed("a")], [null]));
    const withoutFeeds = await report(source([], [null]));

    expect(withFeeds.folderMissing).toBe(true);
    expect(withFeeds.missing).toHaveLength(1);
    expect(withoutFeeds.folderMissing).toBe(false);
  });

  it("is unavailable with the reason when the listing fails", async () => {
    const input = source([], [[]]);
    vi.mocked(input.adapter.list).mockRejectedValue(new Error("EPERM"));

    await expect(checkShardStorage(input)).resolves.toEqual({
      kind: "unavailable",
      reason: "The shard folder could not be listed: EPERM",
    });
  });

  it("does not list anything while the plugin says it is unavailable", async () => {
    const input = source([feed("a")], [[]], {
      getUnavailableReason: () => "Settings failed to load.",
    });

    await expect(checkShardStorage(input)).resolves.toEqual({
      kind: "unavailable",
      reason: "Settings failed to load.",
    });
    expect(input.adapter.list).not.toHaveBeenCalled();
  });
});
