/**
 * Read-only comparison of the Shard storage v2 folder with the feed list
 * (#318, ADR 0055). It lists one folder and never opens, writes, moves or
 * deletes a file. #319 re-runs it before moving anything, and must never offer
 * `other` files for cleanup.
 */
import type { App } from "obsidian";
import type { RssDashboardSettings } from "../types/types";
import {
  getFeedShardPath,
  normalizeFolderPath,
  V2_MIGRATION_MARKER,
} from "./feed-storage-shard";

export interface StorageHealthMissingShard {
  feedName: string;
  path: string;
}

export interface StorageHealthReport {
  kind: "report";
  checkedAt: number;
  folder: string;
  /** The shard folder is absent although feeds are configured. */
  folderMissing: boolean;
  matched: string[];
  missing: StorageHealthMissingShard[];
  /** Unmatched files named like a generated feed ID. */
  orphans: string[];
  /** Every other unmatched JSON file, such as sync conflict copies. */
  other: string[];
}

export type StorageHealthResult =
  StorageHealthReport | { kind: "unavailable"; reason: string };

export interface StorageHealthSource {
  adapter: Pick<App["vault"]["adapter"], "exists" | "list">;
  /** Read on each comparison, so a reload between them is seen. */
  getSettings(): Pick<
    RssDashboardSettings,
    "storageMode" | "storageFolder" | "feeds"
  >;
  getUnavailableReason(): string | null;
  /** Pause before a mismatch is compared again. */
  wait?(): Promise<void>;
}

const RECHECK_DELAY_MS = 2000;

const KNOWN_METADATA_FILES = new Set([
  "data.json",
  "user-state.json",
  "freshrss-state.json",
  V2_MIGRATION_MARKER,
]);

const FRESHRSS_QUARANTINE_FILE = /^freshrss-state\.quarantine-\d+-\d+\.json$/;

export const GENERATED_FEED_ID =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|feed-\d+-[0-9a-z]+)\.json$/i;

function waitForRecheck(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, RECHECK_DELAY_MS);
  });
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

async function compare(
  source: StorageHealthSource,
): Promise<StorageHealthReport> {
  const settings = source.getSettings();
  const folder = normalizeFolderPath(settings.storageFolder);
  const exists = await source.adapter.exists(folder);
  const files = exists ? (await source.adapter.list(folder)).files : [];
  const unmatched = new Set(
    files
      .map(fileName)
      .filter(
        (name) =>
          name.endsWith(".json") &&
          !KNOWN_METADATA_FILES.has(name) &&
          !FRESHRSS_QUARANTINE_FILE.test(name),
      ),
  );

  const present = new Set(unmatched);
  const matched: string[] = [];
  const missing: StorageHealthMissingShard[] = [];
  for (const feed of settings.feeds) {
    const path = getFeedShardPath(folder, feed.feedId ?? "");
    if (feed.feedId && present.has(fileName(path))) {
      unmatched.delete(fileName(path));
      matched.push(path);
    } else {
      missing.push({ feedName: feed.title, path: feed.feedId ? path : "" });
    }
  }

  const orphans: string[] = [];
  const other: string[] = [];
  for (const name of [...unmatched].sort()) {
    (GENERATED_FEED_ID.test(name) ? orphans : other).push(`${folder}/${name}`);
  }

  return {
    kind: "report",
    checkedAt: Date.now(),
    folder,
    folderMissing: !exists && settings.feeds.length > 0,
    matched,
    missing,
    orphans,
    other,
  };
}

export function hasMismatch(report: StorageHealthReport): boolean {
  return (
    report.folderMissing ||
    report.missing.length > 0 ||
    report.orphans.length > 0 ||
    report.other.length > 0
  );
}

/** Keeps only what both comparisons found, to filter out saves in progress. */
function confirmMismatches(
  first: StorageHealthReport,
  second: StorageHealthReport,
): StorageHealthReport {
  const firstMissing = new Set(
    first.missing.map((shard) => `${shard.feedName}\n${shard.path}`),
  );
  const firstOrphans = new Set(first.orphans);
  const firstOther = new Set(first.other);
  return {
    ...second,
    folderMissing: first.folderMissing && second.folderMissing,
    missing: second.missing.filter((shard) =>
      firstMissing.has(`${shard.feedName}\n${shard.path}`),
    ),
    orphans: second.orphans.filter((path) => firstOrphans.has(path)),
    other: second.other.filter((path) => firstOther.has(path)),
  };
}

export async function checkShardStorage(
  source: StorageHealthSource,
): Promise<StorageHealthResult> {
  const unavailable = (): StorageHealthResult | null => {
    const reason =
      source.getUnavailableReason() ??
      (source.getSettings().storageMode === "vault-shards-v2"
        ? null
        : "The check applies to Shard storage v2 only.");
    return reason ? { kind: "unavailable", reason } : null;
  };

  try {
    const before = unavailable();
    if (before) return before;
    const first = await compare(source);
    if (!hasMismatch(first)) return first;
    await (source.wait ?? waitForRecheck)();
    const during = unavailable();
    if (during) return during;
    return confirmMismatches(first, await compare(source));
  } catch (error) {
    return {
      kind: "unavailable",
      reason: `The shard folder could not be listed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}
