import { describe, expect, it } from "vitest";
import {
  defaultMigrationFolder,
  isHiddenFolder,
  migrationFolderProblem,
  toMigrationDestination,
  type MigrationSource,
} from "../../../src/services/migration-destination";

function source(overrides: Partial<MigrationSource> = {}): MigrationSource {
  return {
    mode: "vault-shards",
    storageFolder: "Feeds/shards",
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

  it("treats a dot folder at any depth as hidden", () => {
    expect(isHiddenFolder("Notes/.feeds/data")).toBe(true);
    expect(isHiddenFolder("Notes/feeds.v2")).toBe(false);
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

  it("keeps feed shards in a feeds folder under the destination", () => {
    expect(toMigrationDestination(" My feeds/ ")).toEqual({
      metadataFolder: "My feeds",
      storageFolder: "My feeds/feeds",
    });
  });
});
