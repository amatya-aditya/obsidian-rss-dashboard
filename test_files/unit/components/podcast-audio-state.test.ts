import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import {
  attachLocalDownloadCaveat,
  createPodcastAudioIconButton,
  describePodcastAudioAction,
  describePodcastAudioIconFace,
  describePodcastAudioTransfer,
  isSamePodcastEpisode,
  LOCAL_DOWNLOAD_CAVEAT,
  refreshPodcastAudioIconButtons,
  resolvePodcastAudioViewState,
} from "../../../src/components/podcast-audio-state";
import { PodcastDownloadService } from "../../../src/services/podcast-download-service";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";
import { lucideIconId } from "../test-icon-helpers";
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
      ).toEqual({ label: "Downloading…", percent: null, disabled: false });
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
        title: "Delete downloaded audio",
        icon: "trash-2",
        destructive: true,
      });
      expect(describePodcastAudioAction("deletion-pending").label).toBe("Undo");
      expect(describePodcastAudioAction("downloading").label).toBe("Cancel");
    });

    it("carries the percentage in the name of an icon-only control", () => {
      const face = describePodcastAudioIconFace("downloading", {
        bytesWritten: 42,
        totalBytes: 100,
      });
      expect(face.icon).toBe("loader-2");
      expect(face.label).toBe("Downloading 42%. Cancel download");
      expect(face.action).toBe("cancel");
    });

    it("disables the control while the transfer cannot be stopped", () => {
      const face = describePodcastAudioIconFace("saving", {
        bytesWritten: 100,
        totalBytes: 100,
        saving: true,
      });
      expect(face.disabled).toBe(true);
      expect(face.action).toBeNull();
    });
  });

  describe("icon button", () => {
    function build(service: PodcastDownloadService, item: FeedItem) {
      const host = document.body.createDiv();
      const button = createPodcastAudioIconButton({
        parent: host,
        service,
        episode: item,
        cls: "rss-dashboard-podcast-audio-toggle",
        action: "podcast-audio",
        region: "article-card",
      });
      return { host, button };
    }

    it("acts on the live state instead of the state it was rendered in", async () => {
      const service = new PodcastDownloadService(App.createMock());
      const item = episode();
      const download = vi
        .spyOn(service, "downloadEpisode")
        .mockResolvedValue(null);
      const { button } = build(service, item);

      expect(button).not.toBeNull();
      expect(lucideIconId(button)).toBe("download");
      button.click();
      expect(download).toHaveBeenCalledWith(item);

      vi.spyOn(service, "getAudioFileState").mockReturnValue("available");
      const queueDelete = vi
        .spyOn(service, "queueDeleteEpisode")
        .mockResolvedValue(true);
      refreshPodcastAudioIconButtons(document.body, service);

      expect(lucideIconId(button)).toBe("trash-2");
      expect(button.classList.contains("is-delete")).toBe(true);
      button.click();
      expect(queueDelete).toHaveBeenCalledWith(item);
    });

    it("follows the transfer percentage in the control's name", () => {
      const service = new PodcastDownloadService(App.createMock());
      const item = episode();
      const progress = vi.spyOn(service, "getDownloadProgress");
      progress.mockReturnValue({ bytesWritten: 42, totalBytes: 100 });
      const { button } = build(service, item);
      expect(button.getAttribute("aria-label")).toBe(
        "Downloading 42%. Cancel download",
      );

      progress.mockReturnValue({ bytesWritten: 84, totalBytes: 100 });
      refreshPodcastAudioIconButtons(document.body, service);
      expect(button.getAttribute("aria-label")).toBe(
        "Downloading 84%. Cancel download",
      );
    });

    it("hides itself once the episode is downloaded", () => {
      const service = new PodcastDownloadService(App.createMock());
      const item = episode();
      vi.spyOn(service, "getAudioFileState").mockReturnValue("available");
      const { button } = build(service, item);

      // An unlabeled trash glyph beside Save read as deleting the note.
      expect(button.hidden).toBe(true);

      vi.spyOn(service, "getAudioFileState").mockReturnValue(
        "deletion-pending",
      );
      refreshPodcastAudioIconButtons(document.body, service);
      expect(button.hidden).toBe(false);
      expect(button.getAttribute("aria-label")).toBe("Undo delete");
    });

    it("hides the control when the episode has nothing to manage", () => {
      const service = new PodcastDownloadService(App.createMock());
      const item = episode({ audioUrl: undefined });
      const { button } = build(service, item);
      expect(button.hidden).toBe(true);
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
