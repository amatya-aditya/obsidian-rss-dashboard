import { describe, expect, it } from "vitest";
import {
  YOUTUBE_PLAYER_ALLOW,
  usesYouTubeEmbedHost,
  youTubePlayerSourceUrl,
} from "../../../src/utils/youtube-player-source";

const VIDEO_ID = "z9TFdTqkbPk";
const HOST_PREFIX = "https://releases.obsidian.md/youtube";
const DIRECT_PREFIX = "https://www.youtube-nocookie.com/embed";

describe("youTubePlayerSourceUrl", () => {
  it("builds the URL of Obsidian's embed host", () => {
    expect(youTubePlayerSourceUrl(VIDEO_ID, {}, true)).toBe(
      `${HOST_PREFIX}?v=${VIDEO_ID}&enablejsapi=1`,
    );
  });

  it("uses the host except on an https origin and in the Android app", () => {
    expect(usesYouTubeEmbedHost("app:", false)).toBe(true);
    expect(usesYouTubeEmbedHost("capacitor:", false)).toBe(true);
    expect(usesYouTubeEmbedHost("http:", true)).toBe(false);
    expect(usesYouTubeEmbedHost("https:", false)).toBe(false);
  });

  it("builds the direct nocookie embed URL without the host", () => {
    expect(youTubePlayerSourceUrl(VIDEO_ID, {}, false)).toBe(
      `${DIRECT_PREFIX}/${VIDEO_ID}?rel=0&enablejsapi=1`,
    );
  });

  it("asks the host to autoplay when requested", () => {
    expect(youTubePlayerSourceUrl(VIDEO_ID, { autoplay: true }, true)).toBe(
      `${HOST_PREFIX}?v=${VIDEO_ID}&enablejsapi=1&autoplay=1`,
    );
  });

  it("forwards a resume position as a whole number of seconds", () => {
    const url = youTubePlayerSourceUrl(VIDEO_ID, { startSeconds: 61.9 }, true);
    expect(url).toContain("start=61");
  });

  it("omits start at zero or a negative position", () => {
    expect(
      youTubePlayerSourceUrl(VIDEO_ID, { startSeconds: 0 }, true),
    ).not.toContain("start");
    expect(
      youTubePlayerSourceUrl(VIDEO_ID, { startSeconds: -5 }, true),
    ).not.toContain("start");
  });

  it.each([
    ["a short ID", "short"],
    ["a long ID", "z9TFdTqkbPkX"],
    ["a non-URL-safe ID", "abc def!hijk"],
    ["an empty ID", ""],
  ])("rejects %s", (_label, videoId) => {
    expect(() => youTubePlayerSourceUrl(videoId, {}, true)).toThrow();
  });

  it("asks the direct embed to autoplay from the start time too", () => {
    const url = youTubePlayerSourceUrl(
      VIDEO_ID,
      { autoplay: true, startSeconds: 61 },
      false,
    );
    expect(url).toContain("autoplay=1");
    expect(url).toContain("start=61");
  });

  it("exposes a permission set the host player can autoplay under", () => {
    expect(YOUTUBE_PLAYER_ALLOW).toContain("autoplay");
    expect(YOUTUBE_PLAYER_ALLOW).toContain("encrypted-media");
  });
});
