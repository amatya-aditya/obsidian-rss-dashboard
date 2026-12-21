import { describe, expect, it } from "vitest";
import {
  DEFAULT_FEED_STORAGE_FOLDER,
  DEFAULT_METADATA_FOLDER,
  resolveFeedStorageFolder,
  resolveMetadataFolder,
} from "../../../src/services/storage-defaults";

describe("resolveMetadataFolder()", () => {
  it("falls back to the default folder when the setting is empty", () => {
    for (const value of ["", "   ", "/", undefined]) {
      expect(resolveMetadataFolder(value)).toBe(DEFAULT_METADATA_FOLDER);
    }
  });

  it("trims whitespace and surrounding slashes from a set folder", () => {
    expect(resolveMetadataFolder("  /RSS/meta/ ")).toBe("RSS/meta");
  });
});

describe("resolveFeedStorageFolder()", () => {
  it("falls back to the default feeds folder when the setting is empty", () => {
    for (const value of ["", "  ", undefined]) {
      expect(resolveFeedStorageFolder(value)).toBe(DEFAULT_FEED_STORAGE_FOLDER);
    }
    expect(DEFAULT_FEED_STORAGE_FOLDER).toBe(
      `${DEFAULT_METADATA_FOLDER}/feeds`,
    );
  });

  it("returns a set folder trimmed", () => {
    expect(resolveFeedStorageFolder(" RSS/feeds ")).toBe("RSS/feeds");
  });
});
