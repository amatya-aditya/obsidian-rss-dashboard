import { describe, expect, it } from "vitest";
import {
  describeStorageMode,
  isDeprecatedStorageMode,
} from "../../../src/utils/storage-deprecation-prompt";

describe("isDeprecatedStorageMode", () => {
  it("covers Legacy JSON and Shard storage v1", () => {
    expect(isDeprecatedStorageMode("legacy-json")).toBe(true);
    expect(isDeprecatedStorageMode("vault-shards")).toBe(true);
  });

  it("does not cover Shard storage v2", () => {
    expect(isDeprecatedStorageMode("vault-shards-v2")).toBe(false);
  });
});

describe("describeStorageMode", () => {
  it("uses the canonical storage mode names", () => {
    expect(describeStorageMode("legacy-json")).toBe("Legacy JSON");
    expect(describeStorageMode("vault-shards")).toBe("Shard storage v1");
    expect(describeStorageMode("vault-shards-v2")).toBe("Shard storage v2");
  });
});
