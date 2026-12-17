import { describe, expect, it, vi } from "vitest";
import { renderStagedStorageRecoveryStatus } from "../../../src/components/staged-storage-recovery-status";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

describe("staged storage recovery status", () => {
  it("explains the read-only hold, names missing files, and retries validation", () => {
    const parent = createDiv();
    const onRetry = vi.fn();
    const status = renderStagedStorageRecoveryStatus(parent, {
      issues: ["user-state.json is missing", "feed-a: feed shard is corrupt"],
      onRetry,
    });

    expect(status?.getAttribute("role")).toBe("alert");
    expect(
      status?.querySelector(
        ".rss-staged-storage-recovery-status-heading strong",
      )?.textContent,
    ).toBe("Storage recovery in progress");
    const icon = status?.querySelector(
      ".rss-staged-storage-recovery-status-icon",
    );
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.querySelector("svg.lucide-alert-triangle")).not.toBeNull();
    expect(status?.textContent).toContain("Changes are not being saved");
    expect(status?.textContent).toContain("user-state.json is missing");
    expect(status?.textContent).toContain("feed-a: feed shard is corrupt");
    status?.querySelector("button")?.click();
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("shows the hold while external v2 files are being validated", () => {
    const parent = createDiv();
    const status = renderStagedStorageRecoveryStatus(parent, {
      issues: ["External v2 files are being validated"],
      onRetry: vi.fn(),
    });

    expect(status?.textContent).toContain(
      "External v2 files are being validated",
    );
    expect(status?.textContent).toContain("Changes are not being saved");
  });

  it("does not render after all required files validate", () => {
    const parent = createDiv();
    const status = renderStagedStorageRecoveryStatus(parent, {
      issues: [],
      onRetry: vi.fn(),
    });

    expect(status).toBeNull();
    expect(parent.querySelector("[role=alert]")).toBeNull();
  });
});
