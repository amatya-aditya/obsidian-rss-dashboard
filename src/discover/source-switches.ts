import type { RssDashboardSettings } from "../types/types";

/** The services that Discover takes lists from, each with its own switch. */
export const DISCOVER_SOURCES = [
  { id: "kagi", label: "Kagi videos and blogs" },
  { id: "apple", label: "Apple Podcasts" },
  { id: "bear", label: "Bear Blog" },
] as const;

export type DiscoverSourceId = (typeof DISCOVER_SOURCES)[number]["id"];

export function isSourceOn(
  settings: RssDashboardSettings,
  id: DiscoverSourceId,
): boolean {
  // Test builds had one switch for all of them.
  return settings.discoverSources?.[id] ?? settings.discoverLiveLists !== false;
}

export function setSourceOn(
  settings: RssDashboardSettings,
  id: DiscoverSourceId,
  isOn: boolean,
): void {
  settings.discoverSources = { ...settings.discoverSources, [id]: isOn };
}
