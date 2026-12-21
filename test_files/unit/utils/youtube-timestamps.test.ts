import { describe, expect, it } from "vitest";
import {
  appendYouTubeTimestamp,
  parseYouTubeTimestampLink,
  parseYouTubeTimestampMarkers,
} from "../../../src/utils/youtube-timestamps";

const video = "dQw4w9WgXcQ";

describe("YouTube timestamp notes", () => {
  it("writes a Reader link and a portable YouTube link for the same whole second", () => {
    const edit = appendYouTubeTimestamp("# Video\n", {
      video,
      seconds: 179,
      feed: "channel 1",
      guid: "item/1",
    });

    expect(edit.text).toBe(
      "\n## Timestamps\n\n[2:59](obsidian://rss-dashboard?uriAction=seek-youtube&video=dQw4w9WgXcQ&time=179&feed=channel+1&guid=item%2F1) [YouTube](https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=179s) - \n",
    );
    expect(edit.cursor).toBe(edit.offset + edit.text.length - 1);
    expect(
      parseYouTubeTimestampLink(
        "obsidian://rss-dashboard?uriAction=seek-youtube&video=dQw4w9WgXcQ&time=179",
      ),
    ).toEqual({ video, seconds: 179 });
  });

  it("rejects malformed, negative, unsafe, or non-canonical video targets", () => {
    for (const uri of [
      "obsidian://rss-dashboard?uriAction=seek-youtube&video=short&time=2",
      "obsidian://rss-dashboard?uriAction=seek-youtube&video=dQw4w9WgXcQ&time=-1",
      "obsidian://rss-dashboard?uriAction=seek-youtube&video=dQw4w9WgXcQ&time=9007199254740992",
      "obsidian://rss-dashboard?uriAction=seek-youtube&video=dQw4w9WgXcQ&time=2x",
    ]) {
      expect(parseYouTubeTimestampLink(uri)).toBeNull();
    }
  });

  it("appends repeated timestamps in the section and derives matching markers", () => {
    const first = appendYouTubeTimestamp("# Video\n", { video, seconds: 50 });
    const note =
      "# Video\n" + first.text.replace(" - ", " - Opening") + "## Summary\n";
    const second = appendYouTubeTimestamp(note, {
      video,
      seconds: 9,
      feed: "other-feed",
      guid: "other-item",
    });
    const updated =
      note.slice(0, second.offset) + second.text + note.slice(second.offset);

    expect(updated).toContain("## Summary\n");
    expect(parseYouTubeTimestampMarkers(updated, video)).toEqual([
      { start: 50, description: "Opening" },
      { start: 9, description: "" },
    ]);
    expect(parseYouTubeTimestampMarkers(updated, "abcdefghijk")).toEqual([]);
  });
});
