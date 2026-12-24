import { describe, expect, it } from "vitest";
import { findEditsDuringLoad } from "../../../src/services/settings-load-edits";

function settings(
  title: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    refreshInterval: 30,
    feeds: [{ feedId: "a", url: "https://example.com/a", title, folder: "" }],
    ...extra,
  };
}

function titleOf(merged: Record<string, unknown>): string {
  return (merged.feeds as { title: string }[])[0].title;
}

describe("findEditsDuringLoad (#2227)", () => {
  it("reports nothing when neither side was edited", () => {
    const { groups } = findEditsDuringLoad(settings("A"), settings("A"), {
      saved: settings("A"),
      memory: settings("A"),
    });
    expect(groups).toEqual([]);
  });

  it("combines edits to the replaced and to the loaded settings", () => {
    const { merged, groups } = findEditsDuringLoad(
      settings("A"),
      settings("A", { refreshInterval: 60 }),
      { saved: settings("A"), memory: settings("Renamed") },
    );
    expect(groups.sort()).toEqual(["feeds", "refreshInterval"]);
    expect(titleOf(merged)).toBe("Renamed");
    expect(merged.refreshInterval).toBe(60);
  });

  it("keeps the later edit when both changed the same feed", () => {
    const { merged } = findEditsDuringLoad(settings("A"), settings("Second"), {
      saved: settings("A"),
      memory: settings("First"),
    });
    expect(titleOf(merged)).toBe("Second");
  });

  it("does not add a feed twice when the load gives it an id", () => {
    const loaded = settings("A");
    delete (loaded.feeds as Record<string, unknown>[])[0].feedId;
    const { merged } = findEditsDuringLoad(loaded, settings("A"), {
      saved: settings("A"),
      memory: settings("A"),
    });
    expect(merged.feeds).toMatchObject([{ feedId: "a", title: "A" }]);
  });

  it("ignores refresh bookkeeping", () => {
    const refreshed = settings("A");
    (refreshed.feeds as Record<string, unknown>[])[0].lastUpdated = 123;
    expect(findEditsDuringLoad(settings("A"), refreshed, null).groups).toEqual(
      [],
    );
  });
});
