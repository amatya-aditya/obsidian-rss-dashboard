import { describe, expect, it, vi } from "vitest";
import { renderStorageReadOnlyBanner } from "../../../src/components/storage-read-only-banner";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

describe("storage read-only banner", () => {
  it("offers migration and export actions while read-only", () => {
    const parent = createDiv();
    const onMigrate = vi.fn();
    const onExport = vi.fn();

    const banner = renderStorageReadOnlyBanner(parent, {
      isReadOnly: true,
      storageMode: "legacy-json",
      onMigrate,
      onExport,
    });

    expect(banner?.getAttribute("role")).toBe("region");
    expect(banner?.getAttribute("aria-label")).toBe(
      "Storage read-only actions",
    );
    expect(banner?.textContent).toContain(
      "Legacy JSON storage is no longer writable in RSS Dashboard 3.0.",
    );
    expect(banner?.textContent).toContain(
      "read marks and playback progress are temporary until you migrate or export",
    );
    const buttons = banner?.querySelectorAll("button");
    expect(buttons?.[0]?.textContent).toBe("Migrate storage");
    expect(buttons?.[1]?.textContent).toBe("Export readable data");
    buttons?.[0]?.click();
    buttons?.[1]?.click();
    expect(onMigrate).toHaveBeenCalledOnce();
    expect(onExport).toHaveBeenCalledOnce();
  });

  it("names Shard storage v1 and the RSS Dashboard 3.0 cutoff", () => {
    const parent = createDiv();
    const banner = renderStorageReadOnlyBanner(parent, {
      isReadOnly: true,
      storageMode: "vault-shards",
      onMigrate: vi.fn(),
      onExport: vi.fn(),
    });

    expect(banner?.textContent).toContain(
      "Shard storage v1 is no longer writable in RSS Dashboard 3.0.",
    );
  });

  it("does not render when storage is writable", () => {
    const parent = createDiv();
    const banner = renderStorageReadOnlyBanner(parent, {
      isReadOnly: false,
      storageMode: "vault-shards-v2",
      onMigrate: vi.fn(),
      onExport: vi.fn(),
    });

    expect(banner).toBeNull();
    expect(parent.querySelector(".rss-storage-read-only-banner")).toBeNull();
  });
});
