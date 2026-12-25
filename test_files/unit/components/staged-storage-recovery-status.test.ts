import { describe, expect, it, vi } from "vitest";
import { renderStagedStorageRecoveryStatus } from "../../../src/components/staged-storage-recovery-status";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

installObsidianDomPolyfills();

describe("staged storage recovery status", () => {
  it("explains the read-only hold, names missing files, and retries validation", () => {
    const parent = createDiv();
    const onRetry = vi.fn();
    const status = renderStagedStorageRecoveryStatus(parent, {
      stagedArrivalRecoveryIssues: [
        "user-state.json is missing",
        "feed-a: feed shard is corrupt",
      ],
      retryStagedStorageRecovery: onRetry,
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
      stagedArrivalRecoveryIssues: ["External v2 files are being validated"],
      retryStagedStorageRecovery: vi.fn(),
    });

    expect(status?.textContent).toContain(
      "External v2 files are being validated",
    );
    expect(status?.textContent).toContain("Changes are not being saved");
  });

  it("does not render after all required files validate", () => {
    const parent = createDiv();
    const status = renderStagedStorageRecoveryStatus(parent, {
      stagedArrivalRecoveryIssues: [],
      retryStagedStorageRecovery: vi.fn(),
    });

    expect(status).toBeNull();
    expect(parent.querySelector("[role=alert]")).toBeNull();
  });

  it("offers the older copy and empty marks only while the marks file is unusable", () => {
    const labels = (
      host: Parameters<typeof renderStagedStorageRecoveryStatus>[1],
    ) =>
      Array.from(
        renderStagedStorageRecoveryStatus(createDiv(), {
          stagedArrivalRecoveryIssues: ["user-state.json is missing"],
          ...host,
        })?.querySelectorAll("button") ?? [],
      ).map((button) => button.textContent);

    expect(labels({ userStateRecovery: null })).toEqual(["Retry validation"]);
    expect(labels({ userStateRecovery: { hasCopy: false } })).toEqual([
      "Retry validation",
      "Start with empty marks",
    ]);
    expect(labels({ userStateRecovery: { hasCopy: true } })).toEqual([
      "Retry validation",
      "Restore older copy",
      "Start with empty marks",
    ]);
  });

  it("runs the chosen action once and ignores clicks until it finishes", async () => {
    let finish: () => void = () => {};
    const restoreUserState = vi.fn(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const startWithEmptyUserState = vi.fn(async () => undefined);
    const status = renderStagedStorageRecoveryStatus(createDiv(), {
      stagedArrivalRecoveryIssues: ["user-state.json is missing"],
      userStateRecovery: { hasCopy: true },
      restoreUserState,
      startWithEmptyUserState,
    });
    const [, restore, startEmpty] = Array.from(
      status?.querySelectorAll("button") ?? [],
    );

    restore.click();
    restore.click();
    startEmpty.click();
    expect(restoreUserState).toHaveBeenCalledExactlyOnceWith("copy");
    expect(startWithEmptyUserState).not.toHaveBeenCalled();

    finish();
    await vi.waitFor(() => {
      startEmpty.click();
      expect(startWithEmptyUserState).toHaveBeenCalledOnce();
    });
  });
});
