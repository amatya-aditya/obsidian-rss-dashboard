import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  linkTimestamps,
  unlinkTimestampsFrom,
} from "../../../src/utils/timestamp-links";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

function notes(...children: (string | HTMLElement)[]): HTMLElement {
  const root: HTMLDivElement = createDiv();
  root.append(...children);
  return root;
}

const linksOf = (root: HTMLElement) =>
  Array.from(root.querySelectorAll("button"), (button) => button.textContent);

describe("times in show notes", () => {
  beforeEach(() => installObsidianDomPolyfills());

  it("moves the playhead and keeps the text around each time", () => {
    const onSeek = vi.fn();
    const root = notes("(0:45) Intro, then 1:02:03 - the end");
    linkTimestamps(root, onSeek);

    expect(root.textContent).toBe("(0:45) Intro, then 1:02:03 - the end");
    root.querySelectorAll("button").forEach((button) => button.click());
    expect(onSeek.mock.calls).toEqual([[45], [3723]]);
  });

  it.each([
    "Live at 10:30 am or 7:00 p.m.",
    "Posted 2026-03-01T12:34:56Z",
    "Odds of 3:75, page 1:2, id 12:34:56:78",
    "https://example.com/12:34/x",
  ])("leaves %s alone", (text) => {
    const root = notes(text);
    linkTimestamps(root, vi.fn());
    expect(linksOf(root)).toEqual([]);
  });

  it("links a time at the end of a sentence", () => {
    const root = notes("We get there at 12:34.");
    linkTimestamps(root, vi.fn());
    expect(linksOf(root)).toEqual(["12:34"]);
  });

  it("leaves a time inside a link or code alone", () => {
    const link = createEl("a", { text: "1:00" });
    const root = notes(link, " 2:00 ", createEl("code", { text: "3:00" }));
    linkTimestamps(root, vi.fn());
    expect(linksOf(root)).toEqual(["2:00"]);
  });

  it("turns times past the end of the audio back into text", () => {
    const root = notes("1:00 and 5:00");
    unlinkTimestampsFrom(linkTimestamps(root, vi.fn()), 300);
    expect(linksOf(root)).toEqual(["1:00"]);
    expect(root.textContent).toBe("1:00 and 5:00");
  });
});
