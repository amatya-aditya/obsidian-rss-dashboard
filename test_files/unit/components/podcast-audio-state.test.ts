import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import {
  attachLocalDownloadCaveat,
  describePodcastAudioAction,
  describePodcastAudioTransfer,
  isSamePodcastEpisode,
  LOCAL_DOWNLOAD_CAVEAT,
  resolvePodcastAudioViewState,
} from "../../../src/components/podcast-audio-state";
import { PodcastDownloadService } from "../../../src/services/podcast-download-service";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import type { FeedItem } from "../../../src/types/types";

function episode(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    title: "Ep 1",
    link: "https://example.com/ep1",
    description: "",
    pubDate: "2026-03-01T12:00:00.000Z",
    guid: "guid-ep1",
    feedTitle: "Feed",
    feedUrl: "https://example.com/feed.xml",
    coverImage: "",
    mediaType: "podcast",
    audioUrl: "https://example.com/ep1.mp3",
    ...overrides,
  };
}

describe("podcast audio state", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    document.body.empty();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("episode identity", () => {
    it("matches the service key: one feed and one guid", () => {
      const item = episode();
      expect(isSamePodcastEpisode(item, { ...item })).toBe(true);
      expect(
        isSamePodcastEpisode(item, {
          ...item,
          feedUrl: "https://other.example/feed.xml",
        }),
        // Two shows may reuse a guid, and the service keys by feed too.
      ).toBe(false);
      expect(isSamePodcastEpisode(item, { ...item, guid: "other" })).toBe(
        false,
      );
    });

    it("falls back to the link when the episode has no guid", () => {
      const item = episode({ guid: "" });
      expect(isSamePodcastEpisode(item, { ...item, title: "Renamed" })).toBe(
        true,
      );
      expect(
        isSamePodcastEpisode(item, { ...item, link: "https://x.test" }),
      ).toBe(false);
    });
  });

  describe("view state", () => {
    it("offers nothing for an episode with no audio and no local file", () => {
      const service = new PodcastDownloadService(App.createMock());
      expect(
        resolvePodcastAudioViewState(service, episode({ audioUrl: undefined })),
      ).toBeNull();
    });

    it("reports the transfer before it reports the file", () => {
      const service = new PodcastDownloadService(App.createMock());
      const item = episode();
      vi.spyOn(service, "getDownloadProgress").mockReturnValue({
        bytesWritten: 10,
        totalBytes: 100,
      });
      expect(resolvePodcastAudioViewState(service, item)).toBe("downloading");
    });
  });

  describe("transfer text", () => {
    it("states a real percentage only when the total is known", () => {
      expect(
        describePodcastAudioTransfer({ bytesWritten: 42, totalBytes: 100 }),
      ).toEqual({ label: "Downloading 42%", percent: 42, disabled: false });
      expect(
        describePodcastAudioTransfer({ bytesWritten: 512, totalBytes: null }),
      ).toEqual({
        label: "Downloading 512 B",
        percent: null,
        disabled: false,
      });
    });

    it("says what it is doing once the transfer can no longer be stopped", () => {
      expect(
        describePodcastAudioTransfer({
          bytesWritten: 100,
          totalBytes: 100,
          canceling: true,
        }),
      ).toEqual({ label: "Canceling…", percent: 100, disabled: true });
      expect(
        describePodcastAudioTransfer({
          bytesWritten: 100,
          totalBytes: 100,
          saving: true,
        }),
      ).toEqual({ label: "Saving…", percent: 100, disabled: true });
    });
  });

  describe("actions", () => {
    it("names each state's action once, for menus and labeled buttons", () => {
      expect(describePodcastAudioAction("not-downloaded")).toEqual({
        label: "Download",
        title: "Download podcast audio",
        icon: "download",
        destructive: false,
      });
      expect(describePodcastAudioAction("available")).toEqual({
        label: "Delete",
        title: "Delete podcast download",
        icon: "trash-2",
        destructive: true,
      });
      expect(describePodcastAudioAction("deletion-pending").label).toBe("Undo");
      expect(
        describePodcastAudioAction("deletion-pending", true),
      ).toMatchObject({
        label: "Paused",
        title: "Podcast deletion paused while storage is read-only",
      });
      expect(describePodcastAudioAction("downloading").label).toBe("Cancel");
    });
  });

  describe("local-only caveat", () => {
    it("describes the stored audio rather than renaming the anchor", async () => {
      const anchor = document.body.createSpan({ text: "Downloaded" });
      anchor.setAttribute("tabindex", "0");
      attachLocalDownloadCaveat(anchor, { hover: true, when: () => true });

      anchor.dispatchEvent(new MouseEvent("mouseenter"));
      const tooltip = document.querySelector('[role="tooltip"]');
      expect(tooltip?.textContent).toBe(LOCAL_DOWNLOAD_CAVEAT);
      expect(anchor.getAttribute("aria-describedby")).toBeNull();

      anchor.dispatchEvent(new FocusEvent("focus"));
      expect(anchor.getAttribute("aria-describedby")).toBe(
        tooltip?.getAttribute("id"),
      );
    });

    it("stays away while the state has nothing to caveat", () => {
      const anchor = document.body.createSpan({ text: "Downloading 42%" });
      attachLocalDownloadCaveat(anchor, { hover: true, when: () => false });
      anchor.dispatchEvent(new MouseEvent("mouseenter"));
      expect(document.querySelector('[role="tooltip"]')).toBeNull();
    });
  });
});
