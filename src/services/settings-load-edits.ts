import {
  digestSettings,
  groupsKeptFromMemory,
  mergeSettingsGroups,
} from "./settings-group-merge";

type SettingsSnapshot = Record<string, unknown>;

/** The settings a load replaced, and what this device last saved of them. */
export interface ReplacedSettings {
  saved: SettingsSnapshot;
  memory: SettingsSnapshot;
}

export interface EditsDuringLoad {
  /** The loaded settings with every edit in them. */
  merged: SettingsSnapshot;
  /** The groups that hold an edit; empty when nothing was edited. */
  groups: string[];
}

/**
 * Finds the edits made while settings were loading (#2227). An edit lands
 * either on the settings the load replaced, where `saved` tells it from what
 * was already on disk, or on the loaded ones, where `loaded`, their content
 * before any edit, does. The later edit of the same entry wins. Refresh
 * bookkeeping does not count as an edit.
 */
export function findEditsDuringLoad(
  loaded: SettingsSnapshot,
  live: SettingsSnapshot,
  replaced: ReplacedSettings | null,
): EditsDuringLoad {
  const loadedDigest = digestSettings(loaded);
  let merged = live;
  if (replaced !== null) {
    const carried = mergeSettingsGroups(
      replaced.saved,
      loaded,
      replaced.memory,
    ).merged;
    merged = mergeOverLiveSettings(
      loaded,
      live,
      Object.fromEntries(
        groupsKeptFromMemory(loadedDigest, loaded, carried).map((group) => [
          group,
          carried[group],
        ]),
      ),
    );
  }
  return {
    merged,
    groups: groupsKeptFromMemory(loadedDigest, loaded, merged),
  };
}

/** Puts groups over the loaded settings and keeps what was edited since. */
export function mergeOverLiveSettings(
  loaded: SettingsSnapshot,
  live: SettingsSnapshot,
  groups: SettingsSnapshot,
): SettingsSnapshot {
  if (Object.keys(groups).length === 0) return live;
  return mergeSettingsGroups(loaded, { ...loaded, ...groups }, live).merged;
}
