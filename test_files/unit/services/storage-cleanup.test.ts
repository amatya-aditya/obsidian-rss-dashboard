import { describe, expect, it, vi } from "vitest";
import {
  ORPHAN_MIN_AGE_MS,
  planLegacyCleanup,
  planOrphanCleanup,
  runLegacyCleanup,
  runOrphanCleanup,
  type CleanupSource,
} from "../../../src/services/storage-cleanup";
import type {
  StorageHealthReport,
  StorageHealthResult,
} from "../../../src/services/storage-health-check";
import type { Feed } from "../../../src/types/types";

const NOW = 1_800_000_000_000;
const OLD = NOW - ORPHAN_MIN_AGE_MS - 1000;
const RECENT = NOW - 1000;
const FOLDER = "RSS/feeds";
const ORPHAN_A = "0f8fad5b-d9cb-469f-a165-70867728950e";
const ORPHAN_B = "1f8fad5b-d9cb-469f-a165-70867728950e";
const MATCHED = "2f8fad5b-d9cb-469f-a165-70867728950e";

const path = (id: string) => `${FOLDER}/${id}.json`;

function feed(feedId: string): Feed {
  return { feedId, title: feedId, url: `https://e.com/${feedId}` } as Feed;
}

function report(orphans: string[], matched = 1): StorageHealthReport {
  return {
    kind: "report",
    checkedAt: NOW,
    folder: FOLDER,
    folderMissing: false,
    matched: Array.from({ length: matched }, (_, i) => `${FOLDER}/m${i}.json`),
    missing: [],
    orphans,
    other: [`${FOLDER}/conflict copy.json`],
  };
}

interface Disk {
  files: Map<string, { mtime: number; size: number }>;
  folders: Set<string>;
}

function setup(
  options: {
    orphans?: string[];
    feeds?: Feed[];
    matched?: number;
    health?: StorageHealthResult[];
    block?: () => string | null;
    storageFolder?: string;
    metadataStorageFolder?: string;
    trashSystem?: (p: string) => Promise<boolean>;
    files?: Record<string, { mtime: number; size: number }>;
    folders?: string[];
  } = {},
) {
  const orphans = options.orphans ?? [path(ORPHAN_A), path(ORPHAN_B)];
  const disk: Disk = {
    files: new Map(
      Object.entries(
        options.files ??
          Object.fromEntries(
            orphans.map((p) => [p, { mtime: OLD, size: 100 }]),
          ),
      ),
    ),
    folders: new Set(options.folders ?? []),
  };
  const trashed: string[] = [];
  const health = options.health ?? [report(orphans, options.matched ?? 1)];
  let healthCall = 0;
  const source: CleanupSource = {
    adapter: {
      exists: vi.fn(
        async (p: string) => disk.files.has(p) || disk.folders.has(p),
      ),
      stat: vi.fn(async (p: string) => {
        const file = disk.files.get(p);
        return file
          ? { type: "file" as const, ctime: file.mtime, ...file }
          : null;
      }),
      list: vi.fn(async (folder: string) => ({
        files: [...disk.files.keys()].filter(
          (p) => p.slice(0, p.lastIndexOf("/")) === folder,
        ),
        folders: [...disk.folders].filter(
          (p) => p.slice(0, p.lastIndexOf("/")) === folder,
        ),
      })),
      rmdir: vi.fn(async (p: string) => {
        disk.folders.delete(p);
      }),
      trashSystem: vi.fn(async (p: string) => {
        if (options.trashSystem) return options.trashSystem(p);
        disk.files.delete(p);
        trashed.push(`system:${p}`);
        return true;
      }),
      trashLocal: vi.fn(async (p: string) => {
        disk.files.delete(p);
        trashed.push(`local:${p}`);
      }),
    },
    checkHealth: vi.fn(
      async () => health[Math.min(healthCall++, health.length - 1)],
    ),
    getSettings: () => ({
      storageFolder: options.storageFolder ?? FOLDER,
      metadataStorageFolder: options.metadataStorageFolder ?? "RSS/meta",
      feeds: options.feeds ?? [feed(MATCHED)],
    }),
    getBlockReason: options.block ?? (() => null),
    now: () => NOW,
  };
  return { source, disk, trashed };
}

describe("planOrphanCleanup()", () => {
  it("offers only possible orphans, never matched or other files", async () => {
    const { source } = setup();
    const result = await planOrphanCleanup(source);
    if (result.kind !== "plan") throw new Error(result.reason);
    expect(result.plan.files.map((f) => f.path)).toEqual([
      path(ORPHAN_A),
      path(ORPHAN_B),
    ]);
    expect(result.plan.totalSize).toBe(200);
    expect(result.plan.matchedCount).toBe(1);
    expect(JSON.stringify(result.plan)).not.toContain("conflict copy");
  });

  it("skips files modified in the last 7 days and counts them", async () => {
    const { source } = setup({
      files: {
        [path(ORPHAN_A)]: { mtime: OLD, size: 100 },
        [path(ORPHAN_B)]: { mtime: RECENT, size: 100 },
      },
    });
    const result = await planOrphanCleanup(source);
    if (result.kind !== "plan") throw new Error(result.reason);
    expect(result.plan.files.map((f) => f.path)).toEqual([path(ORPHAN_A)]);
    expect(result.plan.skipped).toEqual([path(ORPHAN_B)]);
  });

  it("skips a file whose age cannot be read", async () => {
    const { source } = setup({
      files: { [path(ORPHAN_A)]: { mtime: OLD, size: 1 } },
    });
    const result = await planOrphanCleanup(source);
    if (result.kind !== "plan") throw new Error(result.reason);
    expect(result.plan.skipped).toEqual([path(ORPHAN_B)]);
  });

  it("is blocked when the feed list is empty", async () => {
    const { source } = setup({ feeds: [] });
    const result = await planOrphanCleanup(source);
    expect(result).toMatchObject({ kind: "blocked" });
    expect((result as { reason: string }).reason).toMatch(
      /feed list is empty/i,
    );
  });

  it("is blocked while the check is unavailable or storage is busy", async () => {
    const unavailable = setup({
      health: [{ kind: "unavailable", reason: "waiting for synced files" }],
    });
    expect(await planOrphanCleanup(unavailable.source)).toEqual({
      kind: "blocked",
      reason: "waiting for synced files",
    });
    const busy = setup({ block: () => "A repair is running." });
    expect(await planOrphanCleanup(busy.source)).toEqual({
      kind: "blocked",
      reason: "A repair is running.",
    });
    expect(busy.source.checkHealth).not.toHaveBeenCalled();
  });

  it("flags orphans that outnumber matched shards", async () => {
    const many = setup({ matched: 1 });
    const result = await planOrphanCleanup(many.source);
    if (result.kind !== "plan") throw new Error(result.reason);
    expect(result.plan.outnumbersMatched).toBe(true);
    const few = setup({ matched: 5 });
    const calm = await planOrphanCleanup(few.source);
    if (calm.kind !== "plan") throw new Error(calm.reason);
    expect(calm.plan.outnumbersMatched).toBe(false);
  });
});

describe("runOrphanCleanup()", () => {
  async function plan(source: CleanupSource) {
    const result = await planOrphanCleanup(source);
    if (result.kind !== "plan") throw new Error(result.reason);
    return result.plan;
  }

  it("trashes every planned file, using trashSystem then trashLocal", async () => {
    const { source, trashed } = setup({
      trashSystem: async () => false,
    });
    const outcome = await runOrphanCleanup(source, await plan(source));
    expect(outcome).toMatchObject({ kind: "done", failed: [], skipped: [] });
    expect(outcome.kind === "done" && outcome.moved).toEqual([
      path(ORPHAN_A),
      path(ORPHAN_B),
    ]);
    expect(trashed).toEqual([
      `local:${path(ORPHAN_A)}`,
      `local:${path(ORPHAN_B)}`,
    ]);
  });

  it("re-runs the check before moving and drops files no longer orphans", async () => {
    const { source, trashed } = setup({
      health: [
        report([path(ORPHAN_A), path(ORPHAN_B)]),
        report([path(ORPHAN_A)]),
      ],
    });
    const planned = await plan(source);
    const outcome = await runOrphanCleanup(source, planned);
    expect(trashed).toEqual([`system:${path(ORPHAN_A)}`]);
    expect(outcome).toMatchObject({ kind: "done", skipped: [path(ORPHAN_B)] });
  });

  it("does not move a file that became matched after the report", async () => {
    const { source, trashed } = setup();
    const planned = await plan(source);
    source.getSettings = () => ({
      storageFolder: FOLDER,
      metadataStorageFolder: "",
      feeds: [feed(MATCHED), feed(ORPHAN_A)],
    });
    const outcome = await runOrphanCleanup(source, planned);
    expect(trashed).toEqual([`system:${path(ORPHAN_B)}`]);
    expect(outcome).toMatchObject({ skipped: [path(ORPHAN_A)] });
  });

  it("does not move a file that changed after the report", async () => {
    const { source, disk, trashed } = setup();
    const planned = await plan(source);
    disk.files.set(path(ORPHAN_A), { mtime: RECENT, size: 100 });
    disk.files.set(path(ORPHAN_B), { mtime: OLD, size: 999 });
    const outcome = await runOrphanCleanup(source, planned);
    expect(trashed).toEqual([]);
    expect(outcome).toMatchObject({
      skipped: [path(ORPHAN_A), path(ORPHAN_B)],
    });
  });

  it("falls back to the vault trash when trashSystem throws", async () => {
    const { source, trashed } = setup({
      trashSystem: async () => {
        throw new Error("unsupported");
      },
    });
    const outcome = await runOrphanCleanup(source, await plan(source));
    expect(outcome).toMatchObject({ kind: "done", failed: [] });
    expect(trashed).toEqual([
      `local:${path(ORPHAN_A)}`,
      `local:${path(ORPHAN_B)}`,
    ]);
  });

  it("continues past a failure and reports it", async () => {
    const { source, trashed } = setup({
      trashSystem: async (p) => p !== path(ORPHAN_A),
    });
    source.adapter.trashLocal = vi.fn(async () => {
      throw new Error("locked");
    });
    const outcome = await runOrphanCleanup(source, await plan(source));
    expect(outcome).toMatchObject({
      kind: "done",
      moved: [path(ORPHAN_B)],
      failed: [{ path: path(ORPHAN_A), reason: "locked" }],
    });
    expect(trashed).toEqual([]);
  });

  it("stops moving when storage becomes busy mid-run", async () => {
    let blocked: string | null = null;
    const { source, trashed } = setup({
      block: () => blocked,
      trashSystem: async () => {
        blocked = "A refresh is running.";
        return true;
      },
    });
    const planned = await plan(source);
    const outcome = await runOrphanCleanup(source, planned);
    expect(outcome).toMatchObject({
      kind: "done",
      moved: [path(ORPHAN_A)],
      skipped: [path(ORPHAN_B)],
    });
    expect(trashed).toEqual([]);
  });

  it("moves nothing when the re-run check is unavailable", async () => {
    const { source, trashed } = setup({
      health: [
        report([path(ORPHAN_A)]),
        { kind: "unavailable", reason: "waiting" },
      ],
    });
    const planned = await plan(source);
    expect(await runOrphanCleanup(source, planned)).toEqual({
      kind: "blocked",
      reason: "waiting",
    });
    expect(trashed).toEqual([]);
  });
});

describe("legacy .rss-dashboard-data cleanup", () => {
  const LEGACY = ".rss-dashboard-data";
  const files = {
    [`${LEGACY}/data.json`]: { mtime: OLD, size: 10 },
    [`${LEGACY}/user-state.json`]: { mtime: OLD, size: 20 },
    [`${LEGACY}/feeds/${ORPHAN_A}.json`]: { mtime: OLD, size: 30 },
    [`${LEGACY}/feeds/notes.json`]: { mtime: OLD, size: 5 },
    [`${LEGACY}/readme.md`]: { mtime: OLD, size: 5 },
  };

  it("is not offered when the feed storage or metadata setting uses it", async () => {
    for (const settings of [
      { storageFolder: `${LEGACY}/feeds` },
      { metadataStorageFolder: LEGACY },
    ]) {
      const { source } = setup({ files, folders: [LEGACY], ...settings });
      expect(await planLegacyCleanup(source)).toMatchObject({
        kind: "blocked",
      });
    }
  });

  it("is not offered when a setting is empty, because the default folder is then live", async () => {
    // An empty Metadata location keeps user-state.json in .rss-dashboard-data,
    // and an empty feed storage folder defaults to .rss-dashboard-data/feeds.
    for (const settings of [
      { metadataStorageFolder: "" },
      { metadataStorageFolder: "  " },
      { storageFolder: "" },
    ]) {
      const { source, trashed } = setup({
        files,
        folders: [LEGACY, `${LEGACY}/feeds`],
        ...settings,
      });
      expect(await planLegacyCleanup(source)).toMatchObject({
        kind: "blocked",
      });
      expect(trashed).toEqual([]);
    }
  });

  it("offers only data.json, user-state.json and generated-style shards", async () => {
    const { source } = setup({ files, folders: [LEGACY, `${LEGACY}/feeds`] });
    const result = await planLegacyCleanup(source);
    if (result.kind !== "plan") throw new Error(result.reason);
    expect(result.plan.files.map((f) => f.path).sort()).toEqual([
      `${LEGACY}/data.json`,
      `${LEGACY}/feeds/${ORPHAN_A}.json`,
      `${LEGACY}/user-state.json`,
    ]);
  });

  it("removes the folders only when they end up empty", async () => {
    const { source, disk } = setup({
      files: {
        [`${LEGACY}/data.json`]: { mtime: OLD, size: 10 },
        [`${LEGACY}/feeds/${ORPHAN_A}.json`]: { mtime: OLD, size: 30 },
      },
      folders: [LEGACY, `${LEGACY}/feeds`],
    });
    const result = await planLegacyCleanup(source);
    if (result.kind !== "plan") throw new Error(result.reason);
    const outcome = await runLegacyCleanup(source, result.plan);
    expect(outcome).toMatchObject({ kind: "done", failed: [] });
    expect(disk.folders.size).toBe(0);
  });

  it("keeps the folders when an unrecognized file stays", async () => {
    const { source, disk } = setup({
      files,
      folders: [LEGACY, `${LEGACY}/feeds`],
    });
    const result = await planLegacyCleanup(source);
    if (result.kind !== "plan") throw new Error(result.reason);
    await runLegacyCleanup(source, result.plan);
    expect([...disk.files.keys()].sort()).toEqual([
      `${LEGACY}/feeds/notes.json`,
      `${LEGACY}/readme.md`,
    ]);
    expect(disk.folders.size).toBe(2);
  });

  it("does not run once a setting starts using the folder", async () => {
    const { source, trashed } = setup({
      files,
      folders: [LEGACY, `${LEGACY}/feeds`],
    });
    const result = await planLegacyCleanup(source);
    if (result.kind !== "plan") throw new Error(result.reason);
    source.getSettings = () => ({
      storageFolder: `${LEGACY}/feeds`,
      metadataStorageFolder: "RSS/meta",
      feeds: [feed(MATCHED)],
    });
    expect(await runLegacyCleanup(source, result.plan)).toMatchObject({
      kind: "blocked",
    });
    expect(trashed).toEqual([]);
  });
});
