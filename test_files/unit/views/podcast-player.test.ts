import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { App, Menu } from "obsidian";
import { PodcastPlayer } from "../../../src/views/podcast-player";
import { PodcastDownloadService } from "../../../src/services/podcast-download-service";
import { legacyExpectedPodcastAudioPath } from "../../../src/services/podcast-download-paths";
import {
  installMediaElementPolyfills,
  installObsidianDomPolyfills,
  signalMediaMetadata,
} from "../test-dom-polyfills";
import { lucideIconId } from "../test-icon-helpers";
import type { FeedItem, Tag } from "../../../src/types/types";

describe("PodcastPlayer", () => {
  beforeEach(() => {
    installObsidianDomPolyfills();
    installMediaElementPolyfills();
    document.body.empty();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function baseEpisode(): FeedItem {
    return {
      title: "Ep 1",
      link: "https://example.com/ep1",
      description: "<p>desc</p>",
      pubDate: "2026-03-01T12:34:56.000Z",
      guid: "guid-ep1",
      read: false,
      starred: false,
      tags: [] as Tag[],
      feedTitle: "Feed",
      feedUrl: "https://example.com/feed.xml",
      coverImage: "",
      mediaType: "podcast" as const,
      audioUrl: "https://example.com/ep1.mp3",
    };
  }

  describe("sleep timer button", () => {
    function loadPlayer(): HTMLElement {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const player = new PodcastPlayer(container, new App(), "obsidian");
      const episode = baseEpisode();
      player.loadEpisode(episode, [episode]);
      return container.querySelector<HTMLElement>(".rss-sleep-timer-btn")!;
    }

    // A native button turns Enter or Space into a click with detail 0 (#1478).
    it("opens the timer menu under the button when a key press activates it", () => {
      const button = loadPlayer();
      const atPosition = vi.spyOn(Menu.prototype, "showAtPosition");
      const atMouse = vi.spyOn(Menu.prototype, "showAtMouseEvent");

      button.dispatchEvent(
        new MouseEvent("click", { bubbles: true, detail: 0 }),
      );

      expect(atPosition).toHaveBeenCalledTimes(1);
      expect(atMouse).not.toHaveBeenCalled();
    });

    it("opens the timer menu at the pointer when clicked", () => {
      const button = loadPlayer();
      const atMouse = vi.spyOn(Menu.prototype, "showAtMouseEvent");

      button.dispatchEvent(
        new MouseEvent("click", { bubbles: true, detail: 1 }),
      );

      expect(atMouse).toHaveBeenCalledTimes(1);
    });

    it("checks the active timer option and leaves the rest unchecked", () => {
      const button = loadPlayer();
      button.click();

      const byTitle = (title: string) =>
        Menu.lastItems.find((item) => item.title === title);
      expect(byTitle("Off")?.checked).toBe(true);
      expect(byTitle("5 minutes")?.checked).toBeNull();
    });

    it("checks End of episode once it is selected", () => {
      const button = loadPlayer();
      button.click();
      Menu.lastItems.find((item) => item.title === "End of episode")?.trigger();

      button.click();
      const byTitle = (title: string) =>
        Menu.lastItems.find((item) => item.title === title);
      expect(byTitle("End of episode")?.checked).toBe(true);
      expect(byTitle("Off")?.checked).toBeNull();
    });
  });

  describe("cover artwork", () => {
    it("keeps the styled placeholder visible until cover artwork loads", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);

      // The player builds its cover detached and only inserts it on `load`, so
      // the image has to be captured at construction. jsdom 30 no longer routes
      // `new Image()` through `document.createElement`, which is what this test
      // used to rely on, so wrap the constructor instead (#512).
      const defaultView = activeDocument.defaultView;
      if (!defaultView) {
        throw new Error("activeDocument has no defaultView");
      }
      const RealImage = defaultView.Image;
      const createdImages: HTMLImageElement[] = [];
      defaultView.Image = function (
        width?: number,
        height?: number,
      ): HTMLImageElement {
        const image = new RealImage(width, height);
        createdImages.push(image);
        return image;
      } as unknown as typeof RealImage;
      onTestFinished(() => {
        defaultView.Image = RealImage;
      });

      const app = new App();
      const player = new PodcastPlayer(container, app, "obsidian");
      const episode = {
        ...baseEpisode(),
        coverImage: "https://example.com/cover.jpg",
      };

      player.loadEpisode(episode, [episode]);

      expect(
        container.querySelector(".podcast-cover-placeholder"),
      ).not.toBeNull();
      expect(container.querySelector(".podcast-cover")).toBeNull();

      const artwork = createdImages.find((element) =>
        element.classList.contains("podcast-cover"),
      );
      expect(artwork).toBeDefined();
      artwork?.dispatchEvent(new Event("load"));

      expect(container.querySelector(".podcast-cover-placeholder")).toBeNull();
      expect(container.querySelector(".podcast-cover")).not.toBeNull();
    });
  });

  it("plays an existing local episode and lets its row undo a deletion", async () => {
    const container = document.body.createDiv();
    const app = App.createMock();
    const service = new PodcastDownloadService(app, () => "Audio");
    await app.vault.createFolder("Audio");
    await app.vault.createFolder("Audio/Feed");
    const episode: FeedItem = {
      ...baseEpisode(),
      audioUrl: "https://example.com/ep1.php",
      enclosure: {
        url: "https://example.com/ep1.php",
        type: "audio/mpeg",
        length: "1024",
      },
    };
    const existingFile = await app.vault.create(
      legacyExpectedPodcastAudioPath("Audio", episode),
      "audio",
    );
    const localResource = "app://local/Audio/Feed/Ep%201.mp3";
    app.vault.getResourcePath = vi.fn(() => localResource);
    const nextEpisode = { ...episode, title: "Ep 2", guid: "guid-ep2" };
    const player = new PodcastPlayer(
      container,
      app,
      "obsidian",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { downloadService: service },
    );

    player.loadEpisode(episode, [episode, nextEpisode]);

    expect(container.querySelector("audio")?.getAttribute("src")).toBe(
      localResource,
    );
    const row = container.querySelector(
      '.episode-list-row[data-episode-guid="guid-ep1"]',
    )?.parentElement;
    expect(row?.querySelector(".episode-list-audio-status")).toBeNull();
    expect(
      container.querySelector(".podcast-download-status-text")?.textContent,
    ).toBe("Downloaded on this device");
    expect(
      container.querySelector(
        ".podcast-download-status-icon svg.svg-icon.lucide-check",
      ),
    ).not.toBeNull();
    expect(
      container
        .querySelector(".podcast-download-status")
        ?.classList.contains("is-downloaded"),
    ).toBe(true);
    void service.queueDeleteEpisode(episode);
    expect(service.isDeletionPending(episode)).toBe(true);

    const queuedRow = container.querySelector(
      '.episode-list-row[data-episode-guid="guid-ep1"]',
    )?.parentElement;
    expect(queuedRow?.querySelector(".episode-list-audio-status")).toBeNull();
    queuedRow
      ?.querySelector<HTMLButtonElement>(".episode-list-audio-action")
      ?.click();
    expect(service.isDeletionPending(episode)).toBe(false);
    expect(app.vault.getAbstractFileByPath(existingFile.path)).toBe(
      existingFile,
    );
    player.destroy();
  });

  describe("download status line", () => {
    function buildPlayer(
      container: HTMLElement,
      app: App,
      service: PodcastDownloadService,
    ): PodcastPlayer {
      return new PodcastPlayer(
        container,
        app,
        "obsidian",
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { downloadService: service },
      );
    }

    function statusLine(container: HTMLElement): HTMLElement {
      return container.querySelector<HTMLElement>(".podcast-download-status")!;
    }

    function statusText(container: HTMLElement): string {
      return (
        container.querySelector<HTMLElement>(".podcast-download-status-text")
          ?.textContent ?? ""
      );
    }

    it("shows the real percentage and a Cancel action while transferring", () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      const episode = baseEpisode();
      vi.spyOn(service, "getDownloadProgress").mockReturnValue({
        bytesWritten: 42,
        totalBytes: 100,
      });
      const cancel = vi.spyOn(service, "cancelDownload").mockReturnValue(true);
      const player = buildPlayer(container, app, service);

      // Two episodes: the playlist row is the announcer in that case.
      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);

      const status = statusLine(container);
      expect(statusText(container)).toBe("Downloading 42%");
      expect(status.classList.contains("is-transfer")).toBe(true);
      // The playlist row is this episode's announcer; the player line is not.
      expect(status.getAttribute("aria-live")).toBe("off");
      const action = status.querySelector<HTMLButtonElement>(
        ".podcast-download-status-action",
      )!;
      expect(action.textContent).toBe("Cancel");
      action.click();
      expect(cancel).toHaveBeenCalledWith(episode);
      player.destroy();
    });

    it("stays indeterminate when the server reports no total size", () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      vi.spyOn(service, "getDownloadProgress").mockReturnValue({
        bytesWritten: 700,
        totalBytes: null,
      });
      const player = buildPlayer(container, app, service);

      player.loadEpisode(baseEpisode(), [baseEpisode()]);

      expect(statusText(container)).toBe("Downloading 700 B");
      player.destroy();
    });

    it("disables Cancel once the transfer can no longer be stopped", () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      const episode = baseEpisode();
      vi.spyOn(service, "getDownloadProgress").mockReturnValue({
        bytesWritten: 100,
        totalBytes: 100,
        canceling: true,
      });
      const cancel = vi.spyOn(service, "cancelDownload").mockReturnValue(true);
      const player = buildPlayer(container, app, service);

      player.loadEpisode(episode, [episode]);

      const status = statusLine(container);
      expect(statusText(container)).toBe("Canceling…");
      const action = status.querySelector<HTMLButtonElement>(
        ".podcast-download-status-action",
      )!;
      expect(action.getAttribute("aria-disabled")).toBe("true");
      action.click();
      expect(cancel).not.toHaveBeenCalled();
      player.destroy();
    });

    it("follows a queued deletion and undoes it from the status line", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      await app.vault.create(service.getExpectedPath(episode), "audio");
      const player = buildPlayer(container, app, service);

      app.vault.getResourcePath = vi.fn(() => "app://local/episode.mp3");
      // The playlist only lists a feed with more than one episode.
      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      expect(statusText(container)).toBe("Downloaded on this device");

      void service.queueDeleteEpisode(episode);
      expect(service.isDeletionPending(episode)).toBe(true);
      expect(statusText(container)).toBe("Deletion pending");
      expect(statusLine(container).classList.contains("is-pending")).toBe(true);

      const undo = statusLine(container).querySelector<HTMLButtonElement>(
        ".podcast-download-status-action",
      )!;
      expect(undo.textContent).toBe("Undo");
      undo.click();

      expect(service.isDeletionPending(episode)).toBe(false);
      expect(statusText(container)).toBe("Downloaded on this device");
      player.destroy();
    });

    it("announces the status itself when the feed has no playlist row", () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      vi.spyOn(service, "getDownloadProgress").mockReturnValue({
        bytesWritten: 42,
        totalBytes: 100,
      });
      const player = buildPlayer(container, app, service);

      player.loadEpisode(baseEpisode(), [baseEpisode()]);

      // A one-episode feed draws no list, so nothing else would announce it.
      expect(statusLine(container).getAttribute("aria-live")).toBe("polite");
      player.destroy();
    });

    it("moves focus to the status text when the action it was on disappears", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      await app.vault.create(service.getExpectedPath(episode), "audio");
      app.vault.getResourcePath = vi.fn(() => "app://local/episode.mp3");
      const player = buildPlayer(container, app, service);
      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);

      await service.queueDeleteEpisode(episode);
      const undo = statusLine(container).querySelector<HTMLButtonElement>(
        ".podcast-download-status-action",
      )!;
      undo.focus();
      undo.click();

      expect(service.isDeletionPending(episode)).toBe(false);
      const text = container.querySelector<HTMLElement>(
        ".podcast-download-status-text",
      )!;
      expect(container.ownerDocument.activeElement).toBe(text);
      player.destroy();
    });

    it("explains on the status line that local audio may not sync", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      await app.vault.create(service.getExpectedPath(episode), "audio");
      app.vault.getResourcePath = vi.fn(() => "app://local/episode.mp3");
      const player = buildPlayer(container, app, service);
      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);

      const text = container.querySelector<HTMLElement>(
        ".podcast-download-status-text",
      )!;
      // The status names the device; the caveat remains content a screen reader
      // reads with it, without an author-supplied name on a generic span (which
      // ARIA does not allow to be named) or a second tooltip from `aria-label`.
      expect(text.textContent).toBe("Downloaded on this device");
      expect(text.getAttribute("aria-label")).toBeNull();
      const hiddenCaveat = container.querySelector<HTMLElement>(
        ".rss-dashboard-visually-hidden",
      );
      expect(hiddenCaveat?.textContent).toBe(
        "Downloaded audio is stored on this device and may not sync to other devices.",
      );
      expect(hiddenCaveat?.hidden).toBe(false);
      expect(document.querySelector('[role="tooltip"]')).toBeNull();

      text.dispatchEvent(new FocusEvent("focus"));

      const tooltip = document.querySelector('[role="tooltip"]');
      expect(tooltip?.textContent).toBe(
        "Downloaded audio is stored on this device and may not sync to other devices.",
      );
      // The name already says it; describing the same control would repeat it.
      expect(text.getAttribute("aria-describedby")).toBeNull();

      text.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      expect(document.querySelector('[role="tooltip"]')).toBeNull();
      player.destroy();
    });

    it("keeps the caveat away while the episode is only downloading", () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      vi.spyOn(service, "getDownloadProgress").mockReturnValue({
        bytesWritten: 42,
        totalBytes: 100,
      });
      const player = buildPlayer(container, app, service);
      player.loadEpisode(baseEpisode(), [baseEpisode()]);

      const text = container.querySelector<HTMLElement>(
        ".podcast-download-status-text",
      )!;
      text.dispatchEvent(new FocusEvent("focus"));

      // Nothing local exists yet, so there is nothing to caveat.
      expect(document.querySelector('[role="tooltip"]')).toBeNull();
      expect(text.getAttribute("tabindex")).toBeNull();
      expect(
        container.querySelector<HTMLElement>(".rss-dashboard-visually-hidden")
          ?.hidden,
      ).toBe(true);
      player.destroy();
    });

    it("stays out of the way for an episode with no local audio", () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      const player = buildPlayer(container, app, service);

      player.loadEpisode(baseEpisode(), [baseEpisode()]);

      const status = statusLine(container);
      expect(statusText(container)).toBe("");
      expect(status.classList.contains("is-transfer")).toBe(false);
      expect(
        status.querySelector(".podcast-download-status-action"),
      ).toBeNull();
      player.destroy();
    });
  });

  describe("audio source", () => {
    function buildPlayer(
      container: HTMLElement,
      app: App,
      service: PodcastDownloadService,
    ): PodcastPlayer {
      return new PodcastPlayer(
        container,
        app,
        "obsidian",
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { downloadService: service },
      );
    }

    /** Accepts one streamed response and lets the transfer finish. */
    function stubDownload(app: App): void {
      vi.spyOn(window, "fetch").mockResolvedValueOnce(
        new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: { "content-type": "audio/mpeg", "content-length": "4" },
        }),
      );

      const adapter = app.vault.adapter;
      const partials = new Map<string, Uint8Array>();
      const originalExists = adapter.exists.bind(adapter);
      adapter.exists = vi.fn(
        async (path: string) => partials.has(path) || originalExists(path),
      );
      adapter.writeBinary = vi.fn(async (path, data) => {
        partials.set(path, new Uint8Array(data));
      });
      adapter.appendBinary = vi.fn(async (path, data) => {
        const current = partials.get(path) ?? new Uint8Array();
        const next = new Uint8Array(current.length + data.byteLength);
        next.set(current);
        next.set(new Uint8Array(data), current.length);
        partials.set(path, next);
      });
      adapter.rename = vi.fn(async (from, to) => {
        const bytes = partials.get(from);
        if (!bytes) throw new Error("Partial file was not written");
        partials.delete(from);
        await app.vault.createBinary(to, bytes.slice().buffer);
      });
      adapter.remove = vi.fn(async (path) => {
        partials.delete(path);
      });
      app.vault.createBinary = vi.fn(async (path) =>
        app.vault.create(path, ""),
      );
    }

    it("plays the episode's own local file instead of streaming it", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      const localFile = await app.vault.create(
        service.getExpectedPath(episode),
        "audio",
      );
      const localResource = "app://local/Audio/Feed/Ep%201.mp3";
      const resourcePath = vi.fn((_file: { path: string }) => localResource);
      app.vault.getResourcePath = resourcePath;
      const player = buildPlayer(container, app, service);

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);

      // The element must be handed this episode's stored file, not just "some"
      // local path: the remote URL would be a stream.
      expect(resourcePath).toHaveBeenCalled();
      expect(resourcePath.mock.calls[0][0]).toMatchObject({
        path: localFile.path,
      });
      expect(container.querySelector("audio")?.getAttribute("src")).toBe(
        localResource,
      );
      player.destroy();
    });

    it("streams the publisher URL when nothing is stored locally", () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      const resourcePath = vi.fn(() => "app://local/never.jpg");
      app.vault.getResourcePath = resourcePath;
      const player = buildPlayer(container, app, service);

      player.loadEpisode(baseEpisode(), [baseEpisode()]);

      expect(resourcePath).not.toHaveBeenCalled();
      expect(container.querySelector("audio")?.getAttribute("src")).toBe(
        "https://example.com/ep1.mp3",
      );
      player.destroy();
    });

    it("switches a playing stream to the local copy once the download finishes", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      const localResource = "app://local/Audio/Feed/Ep%201.mp3";
      const resourcePath = vi.fn((_file: { path: string }) => localResource);
      app.vault.getResourcePath = resourcePath;
      stubDownload(app);
      const player = buildPlayer(container, app, service);

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      expect(audio.getAttribute("src")).toBe("https://example.com/ep1.mp3");
      audio.currentTime = 42;
      audio.dispatchEvent(new Event("play"));

      await service.downloadEpisode(episode);
      signalMediaMetadata(audio);

      // Mid-episode download: the player must stop streaming the remote URL
      // and hand the element the file it just wrote, without losing the spot.
      expect(audio.getAttribute("src")).toBe(localResource);
      expect(audio.currentTime).toBe(42);
      player.destroy();
    });

    it("names the episode on the lock screen until it closes", () => {
      const session: { metadata: MediaMetadataInit | null } = {
        metadata: null,
      };
      vi.stubGlobal(
        "MediaMetadata",
        class {
          constructor(init: MediaMetadataInit) {
            Object.assign(this, init);
          }
        },
      );
      Object.defineProperty(navigator, "mediaSession", {
        value: session,
        configurable: true,
      });
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      const player = buildPlayer(container, app, service);
      const episode = baseEpisode();
      const second = { ...episode, title: "Ep 2", guid: "guid-ep2" };
      const play = () =>
        container.querySelector("audio")!.dispatchEvent(new Event("play"));

      player.loadEpisode(episode, [episode, second]);
      expect(session.metadata).toBeNull();
      play();
      expect(session.metadata?.title).toBe(episode.title);
      player.loadEpisode(second, [episode, second]);
      play();
      expect(session.metadata?.title).toBe("Ep 2");
      player.destroy();
      expect(session.metadata).toBeNull();

      Reflect.deleteProperty(navigator, "mediaSession");
      vi.unstubAllGlobals();
    });

    it("keeps the spot until the local copy reports its metadata", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      const localResource = "app://local/Audio/Feed/Ep%201.mp3";
      app.vault.getResourcePath = vi.fn(() => localResource);
      stubDownload(app);
      const player = buildPlayer(container, app, service);

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      expect(audio.getAttribute("src")).toBe("https://example.com/ep1.mp3");
      audio.currentTime = 42;
      audio.dispatchEvent(new Event("play"));

      await service.downloadEpisode(episode);

      // Mid-episode download: the player stops streaming the remote URL and
      // hands the element the file it just wrote. `load()` emptied the element,
      // so the spot comes back with the local copy's metadata — before it, the
      // element honestly sits at the start.
      expect(audio.getAttribute("src")).toBe(localResource);
      expect(audio.currentTime).toBe(0);

      signalMediaMetadata(audio);

      expect(audio.currentTime).toBe(42);
      player.destroy();
    });

    it("shows the spot it kept rather than the emptied element's start", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      stubDownload(app);
      const player = buildPlayer(container, app, service);

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      audio.currentTime = 42;
      audio.dispatchEvent(new Event("play"));
      audio.dispatchEvent(new Event("timeupdate"));
      const shownTime = () =>
        container.querySelector(".rss-current-time")!.textContent;
      expect(shownTime()).toBe("0:42");

      await service.downloadEpisode(episode);
      // The swapped-in source has not opened yet, so the element reports 0:00.
      audio.dispatchEvent(new Event("timeupdate"));

      expect(shownTime()).toBe("0:42");

      signalMediaMetadata(audio);

      expect(shownTime()).toBe("0:42");
      expect(audio.currentTime).toBe(42);
      player.destroy();
    });

    it("picks playback back up once the switched-in local copy opens", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      stubDownload(app);
      const player = buildPlayer(container, app, service);

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      audio.currentTime = 42;
      audio.dispatchEvent(new Event("play"));
      const playSpy = vi.spyOn(audio, "play");

      await service.downloadEpisode(episode);

      // Nothing plays from the emptied element: the source is not ready.
      expect(playSpy).not.toHaveBeenCalled();

      signalMediaMetadata(audio);

      expect(playSpy).toHaveBeenCalledTimes(1);
      expect(audio.currentTime).toBe(42);
      player.destroy();
    });

    it("keeps a paused episode paused at the same place across the switch", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      stubDownload(app);
      const player = buildPlayer(container, app, service);

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      audio.currentTime = 42;
      const playSpy = vi.spyOn(audio, "play");

      await service.downloadEpisode(episode);
      signalMediaMetadata(audio);

      expect(audio.currentTime).toBe(42);
      expect(playSpy).not.toHaveBeenCalled();
      player.destroy();
    });

    it("returns to the publisher at the last heard position when the copy disappears", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      const localResource = "app://local/Audio/Feed/Ep%201.mp3";
      app.vault.getResourcePath = vi.fn(() => localResource);
      const localFile = await app.vault.create(
        service.getExpectedPath(episode),
        "audio",
      );
      const player = buildPlayer(container, app, service);

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      expect(audio.getAttribute("src")).toBe(localResource);
      audio.currentTime = 450;
      audio.dispatchEvent(new Event("play"));
      audio.dispatchEvent(new Event("timeupdate"));

      // The stored copy leaves the vault behind the plugin's back.
      app.vault.externalDelete(localFile.path);

      expect(audio.getAttribute("src")).toBe("https://example.com/ep1.mp3");
      signalMediaMetadata(audio);

      // Seven and a half minutes in, on the publisher instead of nowhere.
      expect(audio.currentTime).toBe(450);
      player.destroy();
    });

    it("lets the listener retry when a source-switch resume is refused", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      const localFile = await app.vault.create(
        service.getExpectedPath(episode),
        "audio",
      );
      const player = buildPlayer(container, app, service);
      vi.spyOn(console, "error").mockImplementation(() => {});

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      audio.dispatchEvent(new Event("play"));
      app.vault.externalDelete(localFile.path);
      expect(audio.getAttribute("src")).toBe("https://example.com/ep1.mp3");

      const play = vi.spyOn(audio, "play");
      play.mockRejectedValueOnce(new Error("publisher unavailable"));
      signalMediaMetadata(audio);
      await Promise.resolve();
      await Promise.resolve();

      expect(
        container.querySelector(".podcast-player-error")?.textContent,
      ).toBe("Could not play this episode's audio.");

      container.querySelector<HTMLButtonElement>(".rss-play-pause")!.click();

      expect(play).toHaveBeenCalledTimes(2);
      player.destroy();
    });

    it("ignores a refused resume after a new episode starts playing", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      const localFile = await app.vault.create(
        service.getExpectedPath(episode),
        "audio",
      );
      const player = buildPlayer(container, app, service);
      vi.spyOn(console, "error").mockImplementation(() => {});

      player.loadEpisode(episode, [episode]);
      const oldAudio = container.querySelector("audio")!;
      oldAudio.dispatchEvent(new Event("play"));
      app.vault.externalDelete(localFile.path);

      let rejectResume: (error: Error) => void = () => {};
      const pendingResume = new Promise<void>((_resolve, reject) => {
        rejectResume = (error) => reject(error);
      });
      vi.spyOn(oldAudio, "play").mockReturnValue(pendingResume);
      signalMediaMetadata(oldAudio);

      const nextEpisode = {
        ...baseEpisode(),
        title: "Ep 2",
        guid: "guid-ep2",
        audioUrl: "https://example.com/ep2.mp3",
      };
      player.loadEpisode(nextEpisode, [nextEpisode], { autoplay: true });
      const currentAudio = container.querySelector("audio")!;
      const currentPlay = vi.spyOn(currentAudio, "play");
      const currentPause = vi.spyOn(currentAudio, "pause");
      expect(currentAudio.paused).toBe(false);

      rejectResume(new Error("old publisher unavailable"));
      await Promise.resolve();
      await Promise.resolve();

      expect(container.querySelector(".podcast-player-error")).toBeNull();
      container.querySelector<HTMLButtonElement>(".rss-play-pause")!.click();

      expect(currentPause).toHaveBeenCalledTimes(1);
      expect(currentPlay).not.toHaveBeenCalled();
      player.destroy();
    });

    it("leaves the loaded episode alone when another episode's copy disappears", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      const otherEpisode = {
        ...baseEpisode(),
        title: "Ep 2",
        guid: "guid-ep2",
        audioUrl: "https://example.com/ep2.mp3",
      };
      const localResource = "app://local/Audio/Feed/Ep%201.mp3";
      app.vault.getResourcePath = vi.fn(() => localResource);
      const otherFile = await app.vault.create(
        service.getExpectedPath(otherEpisode),
        "audio",
      );
      await app.vault.create(service.getExpectedPath(episode), "audio");
      const player = buildPlayer(container, app, service);

      player.loadEpisode(episode, [episode, otherEpisode]);
      const audio = container.querySelector("audio")!;
      const source = audio.getAttribute("src");
      audio.currentTime = 42;

      app.vault.externalDelete(otherFile.path);

      expect(audio.getAttribute("src")).toBe(source);
      expect(audio.currentTime).toBe(42);
      player.destroy();
    });

    it("streams the publisher when the stored copy cannot open", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      stubDownload(app);
      const player = buildPlayer(container, app, service);
      vi.spyOn(console, "error").mockImplementation(() => {});

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      audio.currentTime = 42;
      audio.dispatchEvent(new Event("play"));
      audio.dispatchEvent(new Event("timeupdate"));

      await service.downloadEpisode(episode);
      // The file is there but unplayable: the element reports an error instead
      // of metadata.
      audio.dispatchEvent(new Event("error"));

      expect(audio.getAttribute("src")).toBe("https://example.com/ep1.mp3");
      // The file is still there, so the download state stays as it was.
      expect(
        container.querySelector(".podcast-download-status-text")!.textContent,
      ).toBe("Downloaded on this device");

      signalMediaMetadata(audio);

      expect(audio.currentTime).toBe(42);
      player.destroy();
    });

    it("returns to the publisher when a playing stored copy stops opening", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      const localResource = "app://local/Audio/Feed/Ep%201.mp3";
      app.vault.getResourcePath = vi.fn(() => localResource);
      await app.vault.create(service.getExpectedPath(episode), "audio");
      const player = buildPlayer(container, app, service);
      vi.spyOn(console, "error").mockImplementation(() => {});

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      expect(audio.getAttribute("src")).toBe(localResource);
      audio.currentTime = 450;
      audio.dispatchEvent(new Event("play"));
      audio.dispatchEvent(new Event("timeupdate"));

      // The copy turns unreadable mid-episode, with no switch in flight.
      audio.dispatchEvent(new Event("error"));

      expect(audio.getAttribute("src")).toBe("https://example.com/ep1.mp3");
      signalMediaMetadata(audio);

      expect(audio.currentTime).toBe(450);
      player.destroy();
    });

    it("saves no progress record of its own while it switches", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      stubDownload(app);
      const onPlaybackProgress = vi.fn();
      const player = new PodcastPlayer(
        container,
        app,
        "obsidian",
        undefined,
        undefined,
        onPlaybackProgress,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { downloadService: service },
      );

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      audio.currentTime = 450;
      audio.dispatchEvent(new Event("play"));
      audio.dispatchEvent(new Event("timeupdate"));
      onPlaybackProgress.mockClear();

      await service.downloadEpisode(episode);
      // The emptied element reports the start, which must not reach the record.
      audio.dispatchEvent(new Event("timeupdate"));
      signalMediaMetadata(audio);

      expect(onPlaybackProgress).not.toHaveBeenCalled();
      player.destroy();
    });

    it("keeps waiting for a slow source instead of dropping the place", async () => {
      vi.useFakeTimers();
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      const localFile = await app.vault.create(
        service.getExpectedPath(episode),
        "audio",
      );
      const player = buildPlayer(container, app, service);
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      audio.currentTime = 450;
      audio.dispatchEvent(new Event("play"));
      audio.dispatchEvent(new Event("timeupdate"));

      app.vault.externalDelete(localFile.path);
      expect(audio.getAttribute("src")).toBe("https://example.com/ep1.mp3");

      // The publisher is slower than the guard. Giving up on the switch would
      // leave the listener at the start of the episode with nothing playing.
      vi.advanceTimersByTime(6000);
      expect(consoleError).not.toHaveBeenCalled();
      expect(container.querySelector(".rss-current-time")!.textContent).toBe(
        "7:30",
      );

      signalMediaMetadata(audio);

      expect(consoleError).not.toHaveBeenCalled();
      expect(audio.currentTime).toBe(450);
      player.destroy();
      vi.useRealTimers();
    });

    it("falls back from the last heard position when the element already reset", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      await app.vault.create(service.getExpectedPath(episode), "audio");
      const player = buildPlayer(container, app, service);
      vi.spyOn(console, "error").mockImplementation(() => {});

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      audio.currentTime = 450;
      audio.dispatchEvent(new Event("play"));
      audio.dispatchEvent(new Event("timeupdate"));

      // A real element forgets the position when its source fails, so the error
      // arrives on an element that already reports the start.
      audio.currentTime = 0;
      audio.dispatchEvent(new Event("error"));
      signalMediaMetadata(audio);

      expect(audio.currentTime).toBe(450);
      player.destroy();
    });

    it("holds the chapter line, scrubber and sleep band while the local copy opens", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = {
        ...baseEpisode(),
        description:
          "<p>desc</p><p>00:00 Cold open<br>01:00 First<br>02:00 Second</p>",
      };
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      stubDownload(app);
      const player = buildPlayer(container, app, service);

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      Object.defineProperty(audio, "duration", {
        configurable: true,
        value: 600,
      });
      // Two and a half minutes in: the third chapter, so a playhead that falls
      // back to the emptied element's 0 would show a different one.
      audio.currentTime = 150;
      audio.dispatchEvent(new Event("play"));
      signalMediaMetadata(audio);
      audio.dispatchEvent(new Event("timeupdate"));

      const chapter = () =>
        container.querySelector(".podcast-chapter-label")!.textContent;
      const shownLength = () =>
        container.querySelector(".rss-duration")!.textContent;
      const scrubber = () =>
        container.querySelector<HTMLProgressElement>(".podcast-progress-bar")!;
      const bandStart = () =>
        container
          .querySelector<HTMLElement>(".podcast-sleep-band")!
          .style.getPropertyValue("--sleep-band-start");

      container.querySelector<HTMLElement>(".rss-sleep-timer-btn")!.click();
      Menu.lastItems.find((entry) => entry.title === "5 minutes")!.trigger();
      audio.dispatchEvent(new Event("timeupdate"));

      expect(chapter()).toBe("Second");
      expect(shownLength()).toBe("10:00");
      expect(scrubber().value).toBe(150);
      expect(bandStart()).toBe("25%");

      await service.downloadEpisode(episode);
      // The emptied element reports neither a position nor a length.
      Object.defineProperty(audio, "duration", {
        configurable: true,
        value: NaN,
      });
      audio.dispatchEvent(new Event("timeupdate"));

      expect(chapter()).toBe("Second");
      expect(shownLength()).toBe("10:00");
      expect(scrubber().value).toBe(150);
      expect(scrubber().max).toBe(600);
      expect(bandStart()).toBe("25%");
      player.destroy();
    });

    it("keeps the last heard position on screen when every source fails", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      const localFile = await app.vault.create(
        service.getExpectedPath(episode),
        "audio",
      );
      const player = buildPlayer(container, app, service);
      vi.spyOn(console, "error").mockImplementation(() => {});

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      audio.currentTime = 450;
      audio.dispatchEvent(new Event("play"));
      audio.dispatchEvent(new Event("timeupdate"));

      app.vault.externalDelete(localFile.path);
      // The publisher fails too, so there is nothing left to play.
      audio.dispatchEvent(new Event("error"));

      expect(container.querySelector(".rss-current-time")!.textContent).toBe(
        "7:30",
      );
      player.destroy();
    });

    it("does not resume a switch the listener paused while it waited", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      const localFile = await app.vault.create(
        service.getExpectedPath(episode),
        "audio",
      );
      const player = buildPlayer(container, app, service);

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      audio.currentTime = 42;
      audio.dispatchEvent(new Event("play"));

      app.vault.externalDelete(localFile.path);
      const playSpy = vi.spyOn(audio, "play");
      const pauseSpy = vi.spyOn(audio, "pause");

      // The element is already paused while the stream opens, so the control
      // must pause by intent rather than read the element back.
      container.querySelector<HTMLElement>(".rss-play-pause")!.click();
      expect(pauseSpy).toHaveBeenCalledTimes(1);

      signalMediaMetadata(audio);

      expect(audio.currentTime).toBe(42);
      expect(playSpy).not.toHaveBeenCalled();
      player.destroy();
    });

    it("does not resume after the sleep timer ends during a switch", async () => {
      vi.useFakeTimers();
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      const localFile = await app.vault.create(
        service.getExpectedPath(episode),
        "audio",
      );
      const player = buildPlayer(container, app, service);
      vi.spyOn(console, "error").mockImplementation(() => {});

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      Object.defineProperty(audio, "duration", {
        configurable: true,
        value: 600,
      });
      audio.currentTime = 42;
      audio.dispatchEvent(new Event("play"));
      container.querySelector<HTMLElement>(".rss-sleep-timer-btn")!.click();
      Menu.lastItems.find((entry) => entry.title === "5 minutes")!.trigger();

      app.vault.externalDelete(localFile.path);
      const playSpy = vi.spyOn(audio, "play");

      // The timer ends while the publisher is still opening.
      vi.advanceTimersByTime(5 * 60 * 1000 + 1000);
      signalMediaMetadata(audio);

      expect(playSpy).not.toHaveBeenCalled();
      expect(
        container
          .querySelector(".rss-sleep-timer-btn")!
          .classList.contains("is-active"),
      ).toBe(false);
      player.destroy();
      vi.useRealTimers();
    });

    it("moves 30 seconds from the held position while a switch waits", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      const localFile = await app.vault.create(
        service.getExpectedPath(episode),
        "audio",
      );
      const player = buildPlayer(container, app, service);

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      audio.currentTime = 42;
      audio.dispatchEvent(new Event("play"));

      app.vault.externalDelete(localFile.path);
      // The element reports 0 while the stream is not open yet.
      container.querySelector<HTMLElement>(".rss-forward")!.click();

      signalMediaMetadata(audio);

      expect(audio.currentTime).toBe(72);
      player.destroy();
    });

    it("does not report a failure for an episode with no audio URL", () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      const player = buildPlayer(container, app, service);
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const episode = {
        ...baseEpisode(),
        audioUrl: undefined,
        enclosure: undefined,
        description: "<p>desc</p>",
      };

      player.loadEpisode(episode, [episode]);
      container.querySelector("audio")!.dispatchEvent(new Event("error"));

      // The player already says there is no audio; an empty source is not a
      // source failure and must not write to the console.
      expect(errorSpy).not.toHaveBeenCalled();
      player.destroy();
    });

    it("logs a refused play instead of letting it escape", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      const player = buildPlayer(container, app, service);
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const episode = baseEpisode();

      player.loadEpisode(episode, [episode]);
      const audio = container.querySelector("audio")!;
      vi.spyOn(audio, "play").mockRejectedValue(
        new DOMException("nothing to play", "NotSupportedError"),
      );

      container.querySelector<HTMLElement>(".rss-play-pause")!.click();
      await Promise.resolve();
      await Promise.resolve();

      expect(errorSpy).toHaveBeenCalledWith(
        "Failed to play audio:",
        expect.anything(),
      );
      player.destroy();
    });

    it("adds nothing that announces the switch", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      stubDownload(app);
      const player = buildPlayer(container, app, service);

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      audio.currentTime = 42;
      audio.dispatchEvent(new Event("play"));
      const announceRegions = () =>
        container.querySelectorAll('[aria-live], [role="status"]').length;
      const before = announceRegions();

      await service.downloadEpisode(episode);
      signalMediaMetadata(audio);

      expect(announceRegions()).toBe(before);
      player.destroy();
    });

    it("leaves the element alone when a transfer fails", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = baseEpisode();
      stubDownload(app);
      vi.spyOn(window, "fetch")
        .mockReset()
        .mockRejectedValueOnce(new TypeError("offline"));
      vi.spyOn(console, "error").mockImplementation(() => {});
      const player = buildPlayer(container, app, service);

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      audio.currentTime = 42;

      await service.downloadEpisode(episode);

      expect(audio.getAttribute("src")).toBe("https://example.com/ep1.mp3");
      expect(audio.currentTime).toBe(42);
      player.destroy();
    });

    it("opens a corrupt stored copy at the saved position on the publisher", async () => {
      // jsdom applies a seek immediately, so the element reports the saved
      // position here where a browser would still be queuing it. The player
      // records the same position when it applies it, which is what carries the
      // place into the fallback when the element never reports it at all.
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      await app.vault.createFolder("Audio");
      await app.vault.createFolder("Audio/Feed");
      const episode = {
        ...baseEpisode(),
        playbackProgress: { position: 320, duration: 600, lastUpdated: 0 },
      };
      app.vault.getResourcePath = vi.fn(
        () => "app://local/Audio/Feed/Ep%201.mp3",
      );
      await app.vault.create(service.getExpectedPath(episode), "audio");
      const player = buildPlayer(container, app, service);
      vi.spyOn(console, "error").mockImplementation(() => {});

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      expect(audio.currentTime).toBe(320);

      // The stored copy will not open, and a failing source forgets the place.
      audio.currentTime = 0;
      audio.dispatchEvent(new Event("error"));
      expect(audio.getAttribute("src")).toBe("https://example.com/ep1.mp3");
      signalMediaMetadata(audio);

      expect(audio.currentTime).toBe(320);
      // The publisher took over, which ADR 0049 keeps silent: only a dead end
      // speaks.
      expect(container.querySelector(".podcast-player-error")).toBeNull();
      player.destroy();
    });

    it("keeps streaming when a notification leaves the file unchanged", async () => {
      const container = document.body.createDiv();
      const app = App.createMock();
      const service = new PodcastDownloadService(app, () => "Audio");
      const resourcePath = vi.fn(() => "app://local/unused.mp3");
      app.vault.getResourcePath = resourcePath;
      const player = buildPlayer(container, app, service);
      const episode = baseEpisode();

      player.loadEpisode(episode, [
        episode,
        { ...episode, title: "Ep 2", guid: "guid-ep2" },
      ]);
      const audio = container.querySelector("audio")!;
      const source = audio.getAttribute("src");
      audio.currentTime = 12;

      // A deletion queued for a different episode must not disturb this one.
      await service.flushPendingDeletions();

      expect(audio.getAttribute("src")).toBe(source);
      expect(audio.currentTime).toBe(12);
      player.destroy();
    });
  });

  describe("sorting", () => {
    it("renders a bounded episode list and loads additional episodes without recreating audio", async () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const app = new App();
      const player = new PodcastPlayer(container, app, "obsidian");
      const episodes = Array.from({ length: 25 }, (_, index) => ({
        ...baseEpisode(),
        title: `Ep ${index + 1}`,
        guid: `guid-${index + 1}`,
        audioUrl: `https://example.com/${index + 1}.mp3`,
      }));

      player.loadEpisode(episodes[4], episodes);

      expect(container.querySelectorAll(".episode-list-row")).toHaveLength(20);
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      expect(container.querySelector(".episode-list-range")?.textContent).toBe(
        "Showing 20 of 25",
      );
      expect(
        container
          .querySelector(".episode-list-row.active")
          ?.getAttribute("data-episode-guid"),
      ).toBe("guid-5");

      const audioBeforePaging = container.querySelector("audio");
      (
        container.querySelector(".episode-list-load-more") as HTMLButtonElement
      ).click();
      expect(container.querySelector("audio")).toBe(audioBeforePaging);
      expect(container.querySelectorAll(".episode-list-row")).toHaveLength(25);
      expect(
        container
          .querySelector(".episode-list-row.active")
          ?.getAttribute("data-episode-guid"),
      ).toBe("guid-5");
    });

    it("does not recreate the audio element when sorting the episode list", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const app = new App();
      const player = new PodcastPlayer(container, app, "obsidian");

      const ep1 = baseEpisode();
      const ep2 = {
        ...ep1,
        title: "Ep 2",
        guid: "guid-2",
        audioUrl: "https://example.com/2.mp3",
      };

      player.loadEpisode(ep1, [ep1, ep2]);

      const audioBefore = (
        player as unknown as { audioElement: HTMLAudioElement }
      ).audioElement;
      const audioDomBefore = container.querySelector("audio");
      expect(audioBefore).toBeTruthy();
      expect(audioDomBefore).toBe(audioBefore);

      (
        player as unknown as { sortPlaylist: (o: "recent" | "oldest") => void }
      ).sortPlaylist("oldest");

      const audioAfter = (
        player as unknown as { audioElement: HTMLAudioElement }
      ).audioElement;
      const audioDomAfter = container.querySelector("audio");
      expect(audioAfter).toBe(audioBefore);
      expect(audioDomAfter).toBe(audioBefore);
    });
  });

  describe("live tag updates", () => {
    it("renders current and playlist tags from the authoritative registry", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const settings = {
        availableTags: [
          { name: "Topic", color: "#234567", textColor: "#765432" },
        ],
      };
      const player = new PodcastPlayer(
        container,
        new App(),
        "obsidian",
        undefined,
        undefined,
        undefined,
        true,
        1,
        false,
        undefined,
        true,
        true,
      );
      player.setTagAppearanceSettings(settings);
      const episode = {
        ...baseEpisode(),
        tags: [{ name: "Topic", color: "#stale", textColor: "#stale" }],
      };

      player.loadEpisode(episode, [
        episode,
        { ...episode, guid: "other", tags: [] },
      ]);

      const chips = container.querySelectorAll<HTMLElement>(
        ".podcast-tag, .episode-list-row-tag",
      );
      expect(chips.length).toBeGreaterThan(1);
      chips.forEach((chip) => {
        expect(chip.style.getPropertyValue("--tag-color")).toBe("#234567");
        expect(chip.style.getPropertyValue("--tag-text-color")).toBe("#765432");
      });
    });

    it("refreshes inherited colors in the player strip and episode list", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const settings: {
        availableTags: { name: string; color?: string; textColor?: string }[];
        defaultTagColor: string;
        defaultTagTextColor: string;
      } = {
        availableTags: [{ name: "Topic" }],
        defaultTagColor: "#345678",
        defaultTagTextColor: "#fef3c7",
      };
      const player = new PodcastPlayer(container, new App(), "obsidian");
      player.setTagAppearanceSettings(settings);
      const episode = { ...baseEpisode(), tags: [{ name: "Topic" }] };
      player.loadEpisode(episode, [
        episode,
        { ...episode, guid: "other", tags: [] },
      ]);

      const expectResolvedColors = (background: string, text: string) => {
        const chips = container.querySelectorAll<HTMLElement>(
          ".podcast-tag, .episode-list-row-tag",
        );
        expect(chips.length).toBeGreaterThan(1);
        chips.forEach((chip) => {
          expect(chip.style.getPropertyValue("--tag-color")).toBe(background);
          expect(chip.style.getPropertyValue("--tag-text-color")).toBe(text);
        });
      };
      expectResolvedColors("#345678", "#fef3c7");

      settings.defaultTagColor = "#789abc";
      settings.defaultTagTextColor = "#111827";
      player.refreshTags();
      player.refreshPlaylistTags(episode.guid);

      expectResolvedColors("#789abc", "#111827");

      settings.availableTags[0] = {
        name: "Topic",
        color: "#123456",
        textColor: "#fedcba",
      };
      player.refreshTags();
      player.refreshPlaylistTags(episode.guid);

      expectResolvedColors("#123456", "#fedcba");
    });

    it("refreshTags + refreshPlaylistTags update player strip and episode-list row", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const app = new App();
      const player = new PodcastPlayer(container, app, "obsidian");

      const ep1 = baseEpisode();
      const ep2 = {
        ...ep1,
        title: "Ep 2",
        guid: "guid-2",
        tags: [{ name: "initial", color: "#00ff00" }],
        audioUrl: "https://example.com/2.mp3",
      };

      player.loadEpisode(ep1, [ep1, ep2]);

      expect(container.querySelector(".podcast-tag-strip")).toBeNull();
      const row = container.querySelector<HTMLElement>(
        `.episode-list-row[data-episode-guid="${ep1.guid}"]`,
      );
      expect(row).not.toBeNull();

      // Add tag assignment
      ep1.tags = ep1.tags ?? [];
      ep1.tags.push({ name: "NewTag", color: "#ff0000" });
      player.refreshTags();
      player.refreshPlaylistTags(ep1.guid);

      const playerTag = container.querySelector(
        ".podcast-tag-strip .podcast-tag",
      );
      expect(playerTag?.textContent).toBe("NewTag");

      const rowTag = container.querySelector(
        `.episode-list-row[data-episode-guid="${ep1.guid}"] .episode-list-row-tag`,
      );
      expect(rowTag?.textContent).toBe("NewTag");

      // Remove tag assignment
      ep1.tags = [];
      player.refreshTags();
      player.refreshPlaylistTags(ep1.guid);

      expect(container.querySelector(".podcast-tag-strip")).toBeNull();
      const rowTagsAfter = container.querySelector(
        `.episode-list-row[data-episode-guid="${ep1.guid}"] .episode-list-row-tags`,
      );
      expect(rowTagsAfter).toBeNull();
    });
  });

  describe("episode details section", () => {
    it("shows the notes in the About tab", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const app = new App();
      const player = new PodcastPlayer(container, app, "obsidian");

      const ep = baseEpisode();
      ep.description = "<p>hello</p>";
      player.loadEpisode(ep);

      const tab = container.querySelector('[role="tab"][aria-selected="true"]');
      expect(tab?.textContent).toBe("About");
      expect(
        container.querySelector('[role="tabpanel"]:not([hidden])')?.textContent,
      ).toContain("hello");
    });

    it("prefers content over description when meaningfully different", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const app = new App();
      const player = new PodcastPlayer(container, app, "obsidian");

      const ep = baseEpisode();
      ep.description = "<p>DESC_UNIQUE</p>";
      ep.content = "<p>CONTENT_UNIQUE</p><p>" + "x".repeat(80) + "</p>"; // ensure length > 40
      player.loadEpisode(ep);

      const notesBody = container.querySelector<HTMLElement>(
        ".podcast-episode-notes-body",
      );
      expect(notesBody).not.toBeNull();
      expect(notesBody?.textContent).toContain("CONTENT_UNIQUE");
      expect(notesBody?.textContent).not.toContain("DESC_UNIQUE");
    });

    it("sanitizes show notes (removes scripts/events, blocks javascript: links)", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const app = new App();
      const player = new PodcastPlayer(container, app, "obsidian");

      const ep = baseEpisode();
      ep.content = `
        <p>
          Hi
          <a href="https://example.com/a" onclick="evil()">safe link</a>
          <a href="javascript:alert(1)">bad link</a>
          <img src="https://example.com/x.png" />
          <script>alert("x")</script>
        </p>
      `;
      player.loadEpisode(ep);

      const notesBody = container.querySelector<HTMLElement>(
        ".podcast-episode-notes-body",
      );
      expect(notesBody).not.toBeNull();
      expect(notesBody?.querySelector("script")).toBeNull();
      expect(notesBody?.querySelector("img")).toBeNull();

      const links = notesBody?.querySelectorAll<HTMLAnchorElement>("a") || [];
      expect(links.length).toBeGreaterThanOrEqual(1);

      const safe = links[0];
      expect(safe.getAttribute("href")).toBe("https://example.com/a");
      expect(safe.getAttribute("target")).toBe("_blank");
      expect(safe.getAttribute("rel")).toBe("noopener noreferrer");
      expect(safe.getAttribute("onclick")).toBeNull();

      const bad = Array.from(links).find((l) =>
        (l.textContent || "").includes("bad link"),
      );
      expect(bad).toBeTruthy();
      expect(bad?.getAttribute("href")).toBeNull();
    });

    it("renders metadata rows only when fields exist", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const app = new App();
      const player = new PodcastPlayer(container, app, "obsidian");

      const ep = baseEpisode();
      ep.content = "<p>notes</p>";
      ep.duration = "1:23";
      ep.explicit = true;
      ep.season = 2;
      ep.episode = 7;
      ep.episodeType = "full";
      ep.category = "Tech";
      ep.enclosure = {
        url: "https://example.com/ep1.mp3",
        type: "audio/mpeg",
        length: "1048576",
      };
      player.loadEpisode(ep);

      const grid = container.querySelector(".podcast-episode-meta");
      expect(grid).not.toBeNull();
      const text = grid?.textContent || "";
      expect(text).toContain("Published");
      expect(text).toContain("Duration");
      expect(text).toContain("1:23");
      expect(text).toContain("Explicit");
      expect(text).toContain("Yes");
      expect(text).toContain("Season");
      expect(text).toContain("2");
      expect(text).toContain("Episode");
      expect(text).toContain("7");
      // Nearly every episode is a "full" one, so that type says nothing.
      expect(text).not.toContain("full");
      expect(text).toContain("Category");
      expect(text).toContain("Tech");
      expect(text).toContain("Link");
      expect(text).toContain("Size");

      const link = container.querySelector<HTMLAnchorElement>(
        ".podcast-episode-meta-value a",
      );
      expect(link?.getAttribute("href")).toBe("https://example.com/ep1");
    });
  });

  describe("default play speed", () => {
    it("initializes with the given defaultPlaySpeed", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const app = new App();
      const player = new PodcastPlayer(
        container,
        app,
        "obsidian",
        undefined,
        undefined,
        undefined,
        true,
        1.5,
      );

      // audioElement is created during render(), which is called by loadEpisode()
      const ep = baseEpisode();
      player.loadEpisode(ep);

      const audio = (player as unknown as { audioElement: HTMLAudioElement })
        .audioElement;
      expect(audio.playbackRate).toBe(1.5);

      const speedBtn = container.querySelector(
        ".rss-speed-control",
      ) as HTMLSelectElement;
      expect(speedBtn).not.toBeNull();
      expect(speedBtn.value).toBe("1.5");
    });
  });

  describe("play speed reporting", () => {
    function buildPlayer(
      container: HTMLElement,
      defaultPlaySpeed: number,
      onPlaySpeedChange: (speed: number) => void,
    ): PodcastPlayer {
      return new PodcastPlayer(
        container,
        new App(),
        "obsidian",
        undefined,
        undefined,
        undefined,
        true,
        defaultPlaySpeed,
        false,
        onPlaySpeedChange,
      );
    }

    function speedControl(container: HTMLElement): HTMLSelectElement {
      return container.querySelector(".rss-speed-control") as HTMLSelectElement;
    }

    it("reports the chosen speed when the user changes the control", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const onPlaySpeedChange = vi.fn();
      const player = buildPlayer(container, 1, onPlaySpeedChange);
      player.loadEpisode(baseEpisode());

      const control = speedControl(container);
      control.value = "2";
      control.dispatchEvent(new Event("change"));

      expect(onPlaySpeedChange).toHaveBeenCalledTimes(1);
      expect(onPlaySpeedChange).toHaveBeenCalledWith(2);
    });

    it("does not report a speed when an episode loads without a change", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const onPlaySpeedChange = vi.fn();
      const player = buildPlayer(container, 1, onPlaySpeedChange);

      player.loadEpisode(baseEpisode());

      expect(onPlaySpeedChange).not.toHaveBeenCalled();
    });

    it("ignores a selected value that is not one of the control's options", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const onPlaySpeedChange = vi.fn();
      const player = buildPlayer(container, 1, onPlaySpeedChange);
      player.loadEpisode(baseEpisode());

      const control = speedControl(container);
      // jsdom stores "" for a value no option matches; `Number("")` is 0, so an
      // unguarded handler would persist and apply 0.
      control.value = "9";
      control.dispatchEvent(new Event("change"));

      expect(onPlaySpeedChange).not.toHaveBeenCalled();
      const audio = (player as unknown as { audioElement: HTMLAudioElement })
        .audioElement;
      expect(audio.playbackRate).toBe(1);
    });

    it("keeps the chosen speed when the next episode loads in the same player", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const player = buildPlayer(container, 1, vi.fn());
      player.loadEpisode(baseEpisode());

      const control = speedControl(container);
      control.value = "1.5";
      control.dispatchEvent(new Event("change"));

      player.loadEpisode({ ...baseEpisode(), guid: "guid-ep2" });

      const audio = (player as unknown as { audioElement: HTMLAudioElement })
        .audioElement;
      expect(audio.playbackRate).toBe(1.5);
      expect(speedControl(container).value).toBe("1.5");
    });

    it("starts a player constructed after the change at the chosen speed", () => {
      // Mirrors the reader/dashboard wiring: the change callback persists the
      // value, and the next player is constructed from the persisted value.
      const settings = { media: { defaultPlaySpeed: 1 } };
      const persist = (speed: number) => {
        settings.media.defaultPlaySpeed = speed;
      };

      const firstContainer: HTMLDivElement = createDiv();
      document.body.appendChild(firstContainer);
      const first = buildPlayer(
        firstContainer,
        settings.media.defaultPlaySpeed,
        persist,
      );
      first.loadEpisode(baseEpisode());
      const control = speedControl(firstContainer);
      control.value = "2";
      control.dispatchEvent(new Event("change"));

      const secondContainer: HTMLDivElement = createDiv();
      document.body.appendChild(secondContainer);
      const second = buildPlayer(
        secondContainer,
        settings.media.defaultPlaySpeed,
        persist,
      );
      second.loadEpisode(baseEpisode());

      const audio = (second as unknown as { audioElement: HTMLAudioElement })
        .audioElement;
      expect(audio.playbackRate).toBe(2);
      expect(speedControl(secondContainer).value).toBe("2");
    });
  });

  describe("autoplay behavior", () => {
    it("ignores the late pause of the episode it replaced", () => {
      const container = document.body.createDiv();
      const player = new PodcastPlayer(container, new App(), "obsidian");
      const first = baseEpisode();
      const second = { ...first, title: "Ep 2", guid: "guid-2" };
      player.loadEpisode(first, [first, second]);
      const replaced = container.querySelector("audio")!;
      replaced.dispatchEvent(new Event("play"));

      player.playQueued(second, [first, second]);
      const audio = container.querySelector("audio")!;
      audio.dispatchEvent(new Event("play"));
      // The browser pauses an element that left the page, and says so later.
      replaced.dispatchEvent(new Event("pause"));

      const button = container.querySelector<HTMLElement>(".rss-play-pause")!;
      expect(lucideIconId(button)).toBe("pause");
      const pause = vi.spyOn(audio, "pause");
      button.click();
      expect(pause).toHaveBeenCalledOnce();
      player.destroy();
    });

    it("shows no failure when a pause interrupts an episode that still loads", async () => {
      const container = document.body.createDiv();
      const player = new PodcastPlayer(container, new App(), "obsidian");
      const episode = baseEpisode();
      player.loadEpisode(episode, [episode]);
      const audio = container.querySelector("audio")!;
      vi.spyOn(audio, "play").mockRejectedValue(
        new DOMException("Interrupted by a call to pause()", "AbortError"),
      );
      container.querySelector<HTMLElement>(".rss-play-pause")!.click();
      await Promise.resolve();
      await Promise.resolve();

      expect(container.querySelector(".podcast-player-error")).toBeNull();
      player.destroy();
    });

    it("stops playing by default at the end of an episode", async () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const app = new App();
      const player = new PodcastPlayer(container, app, "obsidian");

      const ep1 = baseEpisode();
      const ep2 = {
        ...ep1,
        title: "Ep 2",
        guid: "guid-2",
        audioUrl: "https://example.com/2.mp3",
      };

      player.loadEpisode(ep1, [ep1, ep2]);

      const loadSpy = vi.spyOn(player, "loadEpisode");

      (
        player as unknown as { handleEpisodeEnd: () => void }
      ).handleEpisodeEnd();
      await Promise.resolve();

      expect(loadSpy).not.toHaveBeenCalled();

      // Checking if playBtn is not "pause" is a proxy for stopped
      const playBtnAfter =
        container.querySelector<HTMLElement>(".rss-play-pause");
      expect(lucideIconId(playBtnAfter)).toBe("play");
    });

    it("advances to next episode when Autoplay is enabled", async () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const app = new App();
      const player = new PodcastPlayer(container, app, "obsidian");

      const ep1 = baseEpisode();
      const ep2 = {
        ...ep1,
        title: "Ep 2",
        guid: "guid-2",
        audioUrl: "https://example.com/2.mp3",
      };

      player.loadEpisode(ep1, [ep1, ep2]);

      container
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Episode list menu"]',
        )!
        .click();
      Menu.lastItems
        .find(({ title }) => title === "Autoplay next episode")
        ?.trigger();

      const loadSpy = vi.spyOn(player, "loadEpisode");

      (
        player as unknown as { handleEpisodeEnd: () => void }
      ).handleEpisodeEnd();
      await Promise.resolve();

      expect(loadSpy).toHaveBeenCalledWith(
        ep2,
        undefined,
        expect.objectContaining({ autoplay: true, source: "autoplay" }),
      );
    });
  });

  describe("playback progress persistence", () => {
    it("shows saved episode progress in the episode list", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const app = new App();
      const player = new PodcastPlayer(container, app, "obsidian");
      const ep = {
        ...baseEpisode(),
        playbackProgress: {
          position: 30,
          duration: 120,
          lastUpdated: 1,
        },
      };
      const otherEpisode = {
        ...baseEpisode(),
        title: "Ep 2",
        guid: "guid-ep2",
      };

      player.loadEpisode(ep, [ep, otherEpisode]);

      const row = container.querySelector<HTMLElement>(
        `.episode-list-row[data-episode-guid="${ep.guid}"] .episode-list-row-progress`,
      );
      expect(row?.style.getPropertyValue("--progress-width")).toBe("25%");
      player.destroy();
    });

    it("does not recreate the legacy key when playback progress is saved", () => {
      vi.useFakeTimers();
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const app = new App();
      const saveLocalStorage = vi.spyOn(app, "saveLocalStorage");
      const player = new PodcastPlayer(container, app, "obsidian");
      const ep = baseEpisode();
      player.loadEpisode(ep);

      const audio = container.querySelector<HTMLAudioElement>("audio");
      expect(audio).not.toBeNull();
      if (audio) {
        Object.defineProperty(audio, "duration", {
          configurable: true,
          value: 120,
        });
        audio.currentTime = 12;
        audio.dispatchEvent(new Event("play"));
      }

      vi.advanceTimersByTime(1000);
      player.destroy();

      expect(saveLocalStorage).not.toHaveBeenCalledWith(
        "rss-podcast-progress",
        expect.anything(),
      );
      vi.useRealTimers();
    });

    it("starts tracking on play and flushes on pause", () => {
      vi.useFakeTimers();

      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const app = new App();
      const onPlaybackProgress = vi.fn();
      const player = new PodcastPlayer(
        container,
        app,
        "obsidian",
        undefined,
        undefined,
        onPlaybackProgress,
      );

      const ep = baseEpisode();
      player.loadEpisode(ep);

      const audio = container.querySelector<HTMLAudioElement>("audio");
      expect(audio).not.toBeNull();

      Object.defineProperty(audio, "duration", {
        configurable: true,
        value: 120,
      });
      if (audio) {
        audio.currentTime = 12;
        audio.dispatchEvent(new Event("play"));
      }

      vi.advanceTimersByTime(1000);

      expect(onPlaybackProgress).toHaveBeenCalledWith(ep, 12, 120, false);

      if (audio) {
        audio.dispatchEvent(new Event("pause"));
      }

      expect(onPlaybackProgress).toHaveBeenCalledWith(ep, 12, 120, true);

      player.destroy();
      vi.useRealTimers();
    });
  });

  describe("non-finite audio duration (live streams)", () => {
    function loadWithDuration(
      duration: number,
      onPlaybackProgress?: (...args: unknown[]) => void,
    ) {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const player = new PodcastPlayer(
        container,
        new App(),
        "obsidian",
        undefined,
        undefined,
        onPlaybackProgress,
      );
      const ep = baseEpisode();
      player.loadEpisode(ep);
      const audio = container.querySelector<HTMLAudioElement>("audio")!;
      Object.defineProperty(audio, "duration", {
        configurable: true,
        value: duration,
      });
      return { container, player, audio, ep };
    }

    it("keeps the neutral duration label and does not throw on loadedmetadata/timeupdate", () => {
      const { container, player, audio } = loadWithDuration(Infinity);

      expect(() => {
        audio.dispatchEvent(new Event("loadedmetadata"));
        audio.dispatchEvent(new Event("timeupdate"));
      }).not.toThrow();

      const label = container.querySelector(".rss-duration")!.textContent;
      expect(label).not.toContain("Infinity");
      expect(label).toBe("-0:00");
      expect(
        container.querySelector<HTMLProgressElement>(".podcast-progress-bar")!
          .max,
      ).toBe(1);

      player.destroy();
    });

    it.each([NaN, 0, Infinity])(
      "shows the neutral label and does not throw for duration %s",
      (duration) => {
        const { container, player, audio } = loadWithDuration(duration);

        expect(() => {
          audio.dispatchEvent(new Event("loadedmetadata"));
          audio.dispatchEvent(new Event("timeupdate"));
        }).not.toThrow();

        expect(container.querySelector(".rss-duration")!.textContent).toBe(
          "-0:00",
        );

        player.destroy();
      },
    );

    it.each([NaN, 0, Infinity])(
      "does not seek when the seek bar is clicked with duration %s",
      (duration) => {
        const { container, player, audio } = loadWithDuration(duration);
        audio.currentTime = 5;

        container
          .querySelector<HTMLElement>(".podcast-progress-bar")!
          .dispatchEvent(new MouseEvent("click", { clientX: 50 }));

        expect(audio.currentTime).toBe(5);

        player.destroy();
      },
    );

    it("keeps the forward-30 button working with Infinity duration", () => {
      const { container, player, audio } = loadWithDuration(Infinity);
      audio.currentTime = 10;

      container
        .querySelector<HTMLElement>('[aria-label="Forward 30 seconds"]')!
        .click();

      expect(audio.currentTime).toBe(40);

      player.destroy();
    });

    it("skips saving progress inside the last 3 seconds of a finite episode", () => {
      vi.useFakeTimers();
      const onPlaybackProgress = vi.fn();
      const { player, audio } = loadWithDuration(100, onPlaybackProgress);

      audio.currentTime = 98;
      audio.dispatchEvent(new Event("play"));
      vi.advanceTimersByTime(1000);

      expect(onPlaybackProgress).not.toHaveBeenCalled();

      player.destroy();
      vi.useRealTimers();
    });

    it("still renders a finite duration label", () => {
      const { container, player, audio } = loadWithDuration(125);

      audio.dispatchEvent(new Event("loadedmetadata"));

      expect(container.querySelector(".rss-duration")!.textContent).toBe(
        "2:05",
      );

      player.destroy();
    });

    it("saves progress with a zero duration instead of Infinity", () => {
      vi.useFakeTimers();
      const onPlaybackProgress = vi.fn();
      const { player, audio, ep } = loadWithDuration(
        Infinity,
        onPlaybackProgress,
      );

      audio.currentTime = 12;
      audio.dispatchEvent(new Event("play"));
      vi.advanceTimersByTime(1000);

      expect(onPlaybackProgress).toHaveBeenCalledWith(ep, 12, 0, false);

      player.destroy();
      vi.useRealTimers();
    });
  });

  describe("playback failure message", () => {
    function loadPlayer(episode: FeedItem = baseEpisode()): {
      container: HTMLDivElement;
      player: PodcastPlayer;
      audio: HTMLAudioElement;
    } {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const player = new PodcastPlayer(container, new App(), "obsidian");
      player.loadEpisode(episode);
      return { container, player, audio: container.querySelector("audio")! };
    }

    function errorText(container: HTMLElement): string {
      return (
        container.querySelector<HTMLElement>(".podcast-player-error")
          ?.textContent ?? ""
      );
    }

    function announcer(container: HTMLElement): HTMLElement {
      return container.querySelector<HTMLElement>(
        ".podcast-playback-announcer",
      )!;
    }

    /** Records every message the live region announces, in order. */
    function watchAnnouncements(container: HTMLElement): {
      announced: string[];
      stop: () => void;
    } {
      const announced: string[] = [];
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of Array.from(record.addedNodes)) {
            const text = node.textContent ?? "";
            if (text !== "") announced.push(text);
          }
        }
      });
      observer.observe(announcer(container), {
        childList: true,
        subtree: true,
      });
      return { announced, stop: () => observer.disconnect() };
    }

    /** Lets a queued rejection and the observer's own delivery both settle. */
    async function flushAnnouncements(): Promise<void> {
      await Promise.resolve();
      await Promise.resolve();
    }

    it("says the audio could not be played when the publisher source fails", () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const { container, player, audio } = loadPlayer();

      audio.dispatchEvent(new Event("error"));

      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(
        expect.stringContaining("Could not play the podcast audio source"),
      );

      expect(errorText(container)).toBe("Could not play this episode's audio.");
      expect(announcer(container).textContent).toBe(
        "Could not play this episode's audio.",
      );
      player.destroy();
    });

    it("announces a repeated failure of the same source once", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { container, player, audio } = loadPlayer();
      const watch = watchAnnouncements(container);

      audio.dispatchEvent(new Event("error"));
      audio.dispatchEvent(new Event("error"));
      await Promise.resolve();
      watch.stop();

      expect(watch.announced).toEqual(["Could not play this episode's audio."]);
      player.destroy();
    });

    it("clears the failure on the next episode and speaks up for that one", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { container, player, audio } = loadPlayer();
      audio.dispatchEvent(new Event("error"));
      expect(errorText(container)).toBe("Could not play this episode's audio.");

      player.loadEpisode({ ...baseEpisode(), title: "Ep 2", guid: "guid-ep2" });
      expect(errorText(container)).toBe("");

      const watch = watchAnnouncements(container);
      container.querySelector("audio")!.dispatchEvent(new Event("error"));
      await Promise.resolve();
      watch.stop();

      expect(watch.announced).toEqual(["Could not play this episode's audio."]);
      player.destroy();
    });

    it("places the message above the progress bar, not below the episode details", () => {
      // Sighted from a real drive: appended to the card it landed under the
      // Episode details disclosure, a long look away from the button that failed.
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { container, player, audio } = loadPlayer();

      audio.dispatchEvent(new Event("error"));

      const message = container.querySelector(".podcast-player-error");
      const progressArea = container.querySelector(".podcast-progress-area");
      expect(message).not.toBeNull();
      expect(progressArea).not.toBeNull();
      // The message comes before the progress bar in document order, so the
      // listener reads it next to the controls rather than under the details.
      expect(
        message!.compareDocumentPosition(progressArea!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      player.destroy();
    });

    it("says nothing while a source is still opening", () => {
      // A slow host is not a failure: only a refused attempt to play reports.
      // A slow host is not a failure: only a refused attempt to play reports.
      const { container, player } = loadPlayer();

      expect(errorText(container)).toBe("");
      expect(announcer(container).textContent).toBe("");
      player.destroy();
    });

    it("says the audio could not be played when a play is refused", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { container, player, audio } = loadPlayer();
      vi.spyOn(audio, "play").mockRejectedValue(new Error("not allowed"));
      const watch = watchAnnouncements(container);

      container.querySelector<HTMLElement>(".rss-play-pause")!.click();
      await flushAnnouncements();
      watch.stop();

      expect(errorText(container)).toBe("Could not play this episode's audio.");
      expect(watch.announced).toEqual(["Could not play this episode's audio."]);
      player.destroy();
    });

    it("keeps the feed's missing-audio cause apart and announces nothing", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const player = new PodcastPlayer(container, new App(), "obsidian");

      player.loadEpisode({
        ...baseEpisode(),
        audioUrl: undefined,
        description: "<p>desc</p>",
      });

      expect(errorText(container)).toBe(
        "Audio URL not found. Cannot play this podcast.",
      );
      expect(announcer(container).textContent).toBe("");
      player.destroy();
    });
  });

  describe("seek drag listeners", () => {
    it("removes window drag listeners when the player is destroyed mid-drag", () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const player = new PodcastPlayer(container, new App(), "obsidian");
      player.loadEpisode(baseEpisode());

      const removeSpy = vi.spyOn(activeWindow, "removeEventListener");
      const audio = container.querySelector("audio") as HTMLAudioElement;
      Object.defineProperty(audio, "duration", { value: 100 });
      const bar = container.querySelector(".podcast-progress-bar");
      expect(bar).not.toBeNull();

      bar?.dispatchEvent(new MouseEvent("mousedown"));
      player.destroy();

      const removed = removeSpy.mock.calls.map((call) => call[0]);
      expect(removed).toContain("mousemove");
      expect(removed).toContain("mouseup");
    });
  });

  describe("podcast note markers", () => {
    it("does not offer the arrows switch when the note has none", async () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const read = vi.fn(async () => ({
        path: "Episodes/Ep 1.md",
        markers: [],
      }));
      const player = new PodcastPlayer(
        container,
        new App(),
        "obsidian",
        undefined,
        undefined,
        undefined,
        true,
        1,
        false,
        undefined,
        true,
        true,
        {
          notes: {
            identity: () => ({ feed: "fixture", guid: "guid-ep1" }),
            canCapture: () => true,
            capture: vi.fn(async () => {}),
            open: vi.fn(async () => {}),
            read,
          },
        },
      );
      player.loadEpisode(baseEpisode());
      await vi.waitFor(() => expect(read).toHaveBeenCalled());
      await Promise.resolve();

      expect(
        container.querySelector<HTMLElement>(".podcast-timestamp-toolbar")
          ?.hidden,
      ).toBe(true);
      player.destroy();
    });

    it("lets a read-only episode hide and show the arrows of its existing timestamps", async () => {
      const container: HTMLDivElement = createDiv();
      document.body.appendChild(container);
      const notes = {
        identity: () => ({ feed: "fixture", guid: "guid-ep1" }),
        canCapture: () => false,
        capture: vi.fn(async () => {}),
        open: vi.fn(async () => {}),
        read: vi.fn(async () => ({
          path: "Episodes/Ep 1.md",
          markers: [{ start: 20, description: "Key point" }],
        })),
      };
      const player = new PodcastPlayer(
        container,
        new App(),
        "obsidian",
        undefined,
        undefined,
        undefined,
        true,
        1,
        false,
        undefined,
        true,
        true,
        { notes },
      );
      player.loadEpisode(baseEpisode());

      Object.defineProperty(container.querySelector("audio"), "duration", {
        configurable: true,
        value: 100,
      });
      Object.defineProperty(container.querySelector("audio"), "readyState", {
        configurable: true,
        value: 1,
      });
      container
        .querySelector("audio")
        ?.dispatchEvent(new Event("loadedmetadata"));
      await vi.waitFor(() =>
        expect(container.querySelector(".seek-bar-note-marker")).not.toBeNull(),
      );

      const toggle = container.querySelector<HTMLInputElement>(
        ".podcast-timestamp-toolbar input",
      );
      expect(toggle?.checked).toBe(true);
      const row = container.querySelector<HTMLButtonElement>(
        ".rss-note-marker-list button",
      );
      expect(row?.textContent).toBe("0:20Key point");
      expect(row?.hasAttribute("aria-current")).toBe(false);
      row?.click();
      expect(container.querySelector("audio")?.currentTime).toBe(20);
      container.querySelector("audio")?.dispatchEvent(new Event("timeupdate"));
      expect(row?.getAttribute("aria-current")).toBe("true");
      expect(container.querySelector(".podcast-add-timestamp")).toBeNull();

      toggle?.click();
      await vi.waitFor(() =>
        expect(container.querySelector(".seek-bar-note-marker")).toBeNull(),
      );
      // Only the arrows go. The list in the tab stays.
      expect(container.querySelector(".rss-note-marker-list")).not.toBeNull();
      toggle?.click();
      await vi.waitFor(() =>
        expect(container.querySelector(".seek-bar-note-marker")).not.toBeNull(),
      );

      player.destroy();
    });
  });
});
