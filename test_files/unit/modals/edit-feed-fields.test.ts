import { describe, expect, it } from "vitest";
import {
  readEditFeedFields,
  rebaseEditFeedFields,
  type EditFeedFields,
} from "../../../src/modals/feed-manager/edit-feed-fields";
import type { Feed } from "../../../src/types/types";

function fields(changes: Partial<Feed> = {}): EditFeedFields {
  return readEditFeedFields(
    {
      title: "Feed",
      url: "https://example.com/feed.xml",
      folder: "",
      lastUpdated: 0,
      items: [],
      customTags: ["a", "b"],
      ...changes,
    },
    50,
  );
}

describe("rebaseEditFeedFields (#2240)", () => {
  it("takes a synced change to a field the window left alone", () => {
    const opened = fields();

    const result = rebaseEditFeedFields(
      { ...opened, scanInterval: 30 },
      opened,
      fields({ title: "Synced", customTemplate: "T" }),
    );

    expect(result).toMatchObject({
      title: "Synced",
      customTemplate: "T",
      scanInterval: 30,
    });
  });

  it("keeps the window's value of a field both changed", () => {
    const opened = fields();

    const result = rebaseEditFeedFields(
      { ...opened, title: "Mine" },
      opened,
      fields({ title: "Synced" }),
    );

    expect(result.title).toBe("Mine");
  });

  it("combines tags added and removed on both sides", () => {
    const opened = fields();

    const result = rebaseEditFeedFields(
      { ...opened, customTags: ["b", "mine"] },
      opened,
      fields({ customTags: ["a", "b", "synced"] }),
    );

    expect(result.customTags).toEqual(["b", "synced", "mine"]);
  });

  it("changes nothing when the feed did not change", () => {
    const opened = fields();
    const current = { ...opened, customTags: ["b", "a"], folder: "News" };

    expect(rebaseEditFeedFields(current, opened, fields())).toEqual(current);
  });
});
