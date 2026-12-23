import { describe, expect, it } from "vitest";

import { getInheritedTagsAndCategory } from "../../../src/services/media-tag-inheritance";
import { DEFAULT_SETTINGS } from "../../../src/types/types";

function defaultTagNames(mediaType: "article" | "podcast", folder: string) {
  return getInheritedTagsAndCategory(
    { url: "https://example.com/feed", folder, mediaType },
    DEFAULT_SETTINGS.availableTags,
    DEFAULT_SETTINGS.media,
    () => false,
  ).tags.map((tag) => tag.name);
}

describe("default media tags on a new install (#2118)", () => {
  it("tags a podcast feed with Podcast", () => {
    expect(defaultTagNames("podcast", "Podcasts")).toEqual(["Podcast"]);
  });

  it.each(["RSS", "Smallweb"])(
    "sets no default tag for a feed in %s",
    (folder) => {
      expect(defaultTagNames("article", folder)).toEqual([]);
      expect(DEFAULT_SETTINGS.media.defaultRssTags).toEqual([]);
      expect(DEFAULT_SETTINGS.media.defaultSmallwebTags).toEqual([]);
    },
  );
});
