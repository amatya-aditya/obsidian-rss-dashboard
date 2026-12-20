import { describe, expect, it } from "vitest";
import {
  appendPodcastTimestamp,
  parsePodcastTimestampMarkers,
} from "../../../src/utils/podcast-timestamps";

const episode = { feed: "show", guid: "episode one" };

describe("podcast timestamp notes", () => {
  it("creates a timestamp section without changing existing note content", () => {
    const note = "# Episode\n\nOriginal text.\n";
    const edit = appendPodcastTimestamp(note, { ...episode, seconds: 179 });
    expect(edit.offset).toBe(note.length);
    expect(edit.text).toBe(
      "\n## Timestamps\n\n[2:59](obsidian://rss-dashboard?uriAction=seek-podcast&feed=show&guid=episode+one&time=179) - \n",
    );
    expect(edit.cursor).toBe(note.length + edit.text.length - 1);
  });

  it("appends within the real section, ignoring fenced examples and keeping later headings", () => {
    const prefix =
      "# Episode\n\n```md\n## Timestamps\n```\n\n## Timestamps\n\n";
    const first = appendPodcastTimestamp(prefix + "## Summary\n", {
      ...episode,
      seconds: 50,
    });
    const note =
      prefix + first.text.replace(" - ", " - Early point") + "## Summary\n";
    const second = appendPodcastTimestamp(note, { ...episode, seconds: 9 });
    const updated =
      note.slice(0, second.offset) + second.text + note.slice(second.offset);
    expect(updated).toContain("## Summary\n");
    expect(parsePodcastTimestampMarkers(updated, episode)).toEqual([
      { start: 50, description: "Early point" },
      { start: 9, description: "" },
    ]);
    expect(
      parsePodcastTimestampMarkers(updated, { ...episode, guid: "other" }),
    ).toEqual([]);
  });
});
