import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderStorageHealthSection } from "../../../src/settings/tabs/storage-health-section";
import type { StorageCleanupApi } from "../../../src/settings/tabs/storage-cleanup-section";
import type { CleanupPlan } from "../../../src/services/storage-cleanup";
import type { StorageHealthResult } from "../../../src/services/storage-health-check";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

const confirm = vi.hoisted(() => vi.fn());
vi.mock("../../../src/settings/modals/storage-cleanup-modal", () => ({
  StorageCleanupModal: class {
    confirm = confirm;
  },
}));

const REPORT: StorageHealthResult = {
  kind: "report",
  checkedAt: 0,
  folder: "RSS/feeds",
  folderMissing: false,
  matched: ["RSS/feeds/a.json"],
  missing: [],
  orphans: ["RSS/feeds/c.json"],
  other: ["RSS/feeds/copy.json"],
};

const PLAN: CleanupPlan = {
  kind: "orphans",
  folder: "RSS/feeds",
  files: [{ path: "RSS/feeds/c.json", size: 10, mtime: 1 }],
  skipped: [],
  totalSize: 10,
  matchedCount: 1,
  outnumbersMatched: false,
};

function api(overrides: Partial<StorageCleanupApi> = {}): StorageCleanupApi {
  return {
    getBlockReason: () => null,
    planOrphans: vi.fn(async () => ({ kind: "plan" as const, plan: PLAN })),
    runOrphans: vi.fn(async () => ({
      kind: "done" as const,
      moved: ["RSS/feeds/c.json"],
      failed: [],
      skipped: [],
      removedFolders: [],
    })),
    planLegacy: vi.fn(async () => ({
      kind: "blocked" as const,
      reason: "in use",
    })),
    runLegacy: vi.fn(),
    ...overrides,
  };
}

function mount(storageCleanup: StorageCleanupApi, result = REPORT) {
  const plugin = {
    app: {} as never,
    storageCleanup,
    checkStorageHealth: vi.fn(async () => result),
  };
  renderStorageHealthSection(document.body, plugin);
  return plugin;
}

const settled = () => new Promise((resolve) => window.setTimeout(resolve, 0));
const cleanButton = () =>
  Array.from(document.body.querySelectorAll("button")).find(
    (el) => el.textContent === "Clean up…",
  );

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
  vi.restoreAllMocks();
  confirm.mockReset();
});

describe("storage cleanup rows", () => {
  it("offers cleanup only when there are possible orphans", async () => {
    mount(api(), { ...REPORT, orphans: [] });
    await settled();
    expect(cleanButton()).toBeUndefined();
  });

  it("changes nothing when the confirmation is cancelled", async () => {
    confirm.mockResolvedValue(false);
    const cleanup = api();
    mount(cleanup);
    await settled();
    cleanButton()?.click();
    await settled();
    expect(cleanup.runOrphans).not.toHaveBeenCalled();
  });

  it("runs the cleanup after confirmation, then re-runs the check", async () => {
    confirm.mockResolvedValue(true);
    const cleanup = api();
    const plugin = mount(cleanup);
    await settled();
    cleanButton()?.click();
    await settled();
    await settled();
    expect(cleanup.runOrphans).toHaveBeenCalledWith(PLAN);
    expect(plugin.checkStorageHealth).toHaveBeenCalledTimes(2);
    expect(document.body.textContent).toContain("Moved 1 file to the trash.");
  });

  it("reports failed files with their paths so cleanup can be retried", async () => {
    confirm.mockResolvedValue(true);
    const cleanup = api({
      runOrphans: vi.fn(async () => ({
        kind: "done" as const,
        moved: [],
        failed: [{ path: "RSS/feeds/c.json", reason: "locked" }],
        skipped: [],
        removedFolders: [],
      })),
    });
    mount(cleanup);
    await settled();
    cleanButton()?.click();
    await settled();
    await settled();
    expect(document.body.textContent).toContain("RSS/feeds/c.json: locked");
    expect(document.body.textContent).toContain("retry");
  });

  it("disables cleanup while storage is busy", async () => {
    mount(api({ getBlockReason: () => "A refresh is running." }));
    await settled();
    expect(cleanButton()?.disabled).toBe(true);
  });

  it("shows no cleanup rows while the check is unavailable", async () => {
    mount(api(), { kind: "unavailable", reason: "waiting" });
    await settled();
    expect(cleanButton()).toBeUndefined();
  });

  it("shows a notice instead of a modal when planning is blocked", async () => {
    const cleanup = api({
      planOrphans: vi.fn(async () => ({
        kind: "blocked" as const,
        reason: "The feed list is empty.",
      })),
    });
    mount(cleanup);
    await settled();
    cleanButton()?.click();
    await settled();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("offers the old default folder as a separate recovery-copy row", async () => {
    const cleanup = api({
      planLegacy: vi.fn(async () => ({
        kind: "plan" as const,
        plan: {
          ...PLAN,
          kind: "legacy" as const,
          folder: ".rss-dashboard-data",
        },
      })),
    });
    mount(cleanup);
    await settled();
    expect(document.body.textContent).toContain("Old default storage folder");
    expect(document.body.textContent).toContain("Possible recovery copy");
    expect(
      Array.from(document.body.querySelectorAll("button")).filter(
        (el) => el.textContent === "Clean up…",
      ),
    ).toHaveLength(2);
  });
});
