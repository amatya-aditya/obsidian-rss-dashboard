import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Platform } from "obsidian";
import {
  getDefaultItemLimit,
  getGlobalRefreshInterval,
  isSidebarCollapsed,
  toggleSidebarCollapsed,
} from "../../../src/utils/mobile-settings";

describe("shared settings on a phone or tablet (#2287)", () => {
  const originalIsMobile = Platform.isMobile;

  beforeEach(() => {
    Platform.isMobile = true;
  });

  afterEach(() => {
    Platform.isMobile = originalIsMobile;
  });

  it.each([
    [200, 50],
    [25, 25],
    [0, 0],
  ])("uses an item limit of %i as %i", (maxItems, expected) => {
    expect(getDefaultItemLimit({ maxItems })).toBe(expected);
    Platform.isMobile = false;
    expect(getDefaultItemLimit({ maxItems })).toBe(maxItems);
  });

  it.each([
    [15, 60],
    [120, 120],
    [0, 0],
  ])(
    "uses a refresh interval of %i minutes as %i",
    (refreshInterval, expected) => {
      expect(getGlobalRefreshInterval({ refreshInterval })).toBe(expected);
      Platform.isMobile = false;
      expect(getGlobalRefreshInterval({ refreshInterval })).toBe(
        refreshInterval,
      );
    },
  );

  it("starts with the sidebar collapsed and toggles it without a save", () => {
    const settings = { sidebarCollapsed: false };

    expect(isSidebarCollapsed(settings)).toBe(true);
    expect(toggleSidebarCollapsed(settings)).toBe(false);
    expect(isSidebarCollapsed(settings)).toBe(false);
    expect(settings.sidebarCollapsed).toBe(false);

    toggleSidebarCollapsed(settings);
  });

  it("saves the sidebar state on a desktop", () => {
    Platform.isMobile = false;
    const settings = { sidebarCollapsed: false };

    expect(toggleSidebarCollapsed(settings)).toBe(true);
    expect(settings.sidebarCollapsed).toBe(true);
    expect(isSidebarCollapsed(settings)).toBe(true);
  });
});
