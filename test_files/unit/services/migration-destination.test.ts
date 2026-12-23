import { describe, expect, it } from "vitest";
import {
  defaultMigrationFolder,
  matchExistingFolderCase,
  migrationFolderProblem,
  toMigrationDestination,
  type MigrationSource,
} from "../../../src/services/migration-destination";

function source(overrides: Partial<MigrationSource> = {}): MigrationSource {
  return {
    mode: "vault-shards",
    storageFolder: "Feeds/shards",
    metadataFolder: "Meta",
    configDir: ".vault-config",
    ...overrides,
  };
}

describe("migration destination", () => {
  it("offers hidden storage only to a vault that uses hidden storage", () => {
    expect(defaultMigrationFolder(source())).toBe("RSS Dashboard/Feed storage");
    for (const storageFolder of ["", ".rss-dashboard-data/feeds"]) {
      expect(defaultMigrationFolder(source({ storageFolder }))).toBe(
        ".rss-dashboard-data-v2",
      );
    }
  });

  it("offers another visible folder when the source uses the usual one", () => {
    for (const used of [
      { storageFolder: "RSS Dashboard" },
      { metadataFolder: "rss dashboard" },
    ]) {
      const from = source(used);
      const folder = defaultMigrationFolder(from);
      expect(folder).not.toBe("RSS Dashboard/Feed storage");
      expect(migrationFolderProblem(folder, from)).toBeNull();
    }
  });

  it.each([
    "",
    " / ",
    "../outside",
    "Notes/../../outside",
    "C:\\feeds",
    ".vault-config/plugins",
    "Feeds",
    "feeds/SHARDS",
    "Feeds/shards/new",
    "meta/new",
  ])("rejects %j", (folder) => {
    expect(migrationFolderProblem(folder, source())).not.toBeNull();
  });

  it("accepts a sibling whose name starts like the source", () => {
    expect(migrationFolderProblem("Feeds/shards-v2", source())).toBeNull();
  });

  it("does not reserve the unused shard folder of a Legacy JSON vault", () => {
    expect(
      migrationFolderProblem("Feeds", source({ mode: "legacy-json" })),
    ).toBeNull();
  });

  describe("matching the case of folders on disk", () => {
    // A disk that ignores case but keeps the spelling, like Windows or macOS.
    function disk(folders: string[], ignoresCase = true) {
      const key = (path: string) => (ignoresCase ? path.toLowerCase() : path);
      return {
        exists: async (path: string) =>
          folders.some((folder) => key(folder) === key(path)),
        list: async (path: string) => ({
          folders: folders.filter(
            (folder) =>
              folder.split("/").slice(0, -1).join("/") ===
              (path === "/" ? "" : path),
          ),
        }),
      };
    }

    it("uses the spelling of the folders that exist and keeps the rest", async () => {
      expect(
        await matchExistingFolderCase(
          "rss dashboard/feed storage/New",
          disk(["RSS Dashboard", "RSS Dashboard/Feed storage"]),
        ),
      ).toBe("RSS Dashboard/Feed storage/New");
    });

    it("keeps the typed case on a case-sensitive disk", async () => {
      expect(await matchExistingFolderCase("rss", disk(["RSS"], false))).toBe(
        "rss",
      );
      expect(
        await matchExistingFolderCase("rss", disk(["RSS", "rss"], false)),
      ).toBe("rss");
    });
  });

  it("keeps feed shards in a feeds folder under the destination", () => {
    expect(toMigrationDestination(" My feeds/ ")).toEqual({
      metadataFolder: "My feeds",
      storageFolder: "My feeds/feeds",
    });
  });
});
