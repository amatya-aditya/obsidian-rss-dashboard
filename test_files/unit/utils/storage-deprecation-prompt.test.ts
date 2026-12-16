import { describe, expect, it } from "vitest";
import {
  describeStorageMode,
  isDeprecatedStorageMode,
  shouldShowStorageDeprecationPrompt,
} from "../../../src/utils/storage-deprecation-prompt";
import type { RssDashboardSettings } from "../../../src/types/types";

describe("isDeprecatedStorageMode", () => {
  it("covers Legacy JSON and Shard storage v1", () => {
    expect(isDeprecatedStorageMode("legacy-json")).toBe(true);
    expect(isDeprecatedStorageMode("vault-shards")).toBe(true);
  });

  it("does not cover Shard storage v2", () => {
    expect(isDeprecatedStorageMode("vault-shards-v2")).toBe(false);
  });
});

describe("shouldShowStorageDeprecationPrompt", () => {
  it("shows for deprecated modes without checking the plugin version", () => {
    expect(
      shouldShowStorageDeprecationPrompt({ storageMode: "legacy-json" }),
    ).toBe(true);
    expect(
      shouldShowStorageDeprecationPrompt({ storageMode: "vault-shards" }),
    ).toBe(true);
  });

  it("ignores legacy version deferrals", () => {
    const settings = {
      storageMode: "legacy-json",
      storageMigrationDismissedUntil: "4.0.0",
      storageMigrationDeferralCount: 3,
    } as unknown as RssDashboardSettings;
    expect(shouldShowStorageDeprecationPrompt(settings)).toBe(true);
  });

  it("stays hidden for Shard storage v2", () => {
    expect(
      shouldShowStorageDeprecationPrompt({ storageMode: "vault-shards-v2" }),
    ).toBe(false);
  });
});

describe("describeStorageMode", () => {
  it("uses the canonical storage mode names", () => {
    expect(describeStorageMode("legacy-json")).toBe("Legacy JSON");
    expect(describeStorageMode("vault-shards")).toBe("Shard storage v1");
    expect(describeStorageMode("vault-shards-v2")).toBe("Shard storage v2");
  });
});
