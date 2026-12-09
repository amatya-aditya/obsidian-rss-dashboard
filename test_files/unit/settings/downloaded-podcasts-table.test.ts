import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { renderMediaSettingsTab } from "../../../src/settings/tabs/media-settings-tab";
import { PodcastDownloadService } from "../../../src/services/podcast-download-service";
import { PodcastDownloadRecordStore } from "../../../src/services/podcast-download-records";
import {
  PODCAST_DOWNLOAD_INITIAL_ROWS,
  buildPodcastDownloadInventory,
} from "../../../src/services/podcast-download-inventory";
import { expectedPodcastAudioPath } from "../../../src/services/podcast-download-paths";
import { installObsidianDomPolyfills } from "../test-dom-polyfills";

const folder = "RSS Dashboard/Saved podcasts";

const episode: FeedItem = {
  title: "A useful episode",
  link: "https://example.com/episode",
  description: "",
  pubDate: "2026-04-03T12:00:00.000Z",
  guid: "episode-42",
  feedTitle: "Example Show",
  feedUrl: "https://example.com/feed.xml",
  coverImage: "",
  mediaType: "podcast",
  audioUrl: "https://cdn.example.com/audio/episode-42.mp3",
};

function settingsWithFeeds(feeds: Feed[] = []): RssDashboardSettings {
  const settings = JSON.parse(
    JSON.stringify(DEFAULT_SETTINGS),
  ) as RssDashboardSettings;
  settings.feeds = feeds;
  return settings;
}

function podcastFeed(items: FeedItem[] = [episode]): Feed {
  return {
    title: "Example Show",
    url: "https://example.com/feed.xml",
    folder: "Podcasts",
    items,
    lastUpdated: 0,
    mediaType: "podcast",
  };
}

function createPlugin(
  app: App,
  settings: RssDashboardSettings,
  service: PodcastDownloadService,
  records: PodcastDownloadRecordStore,
) {
  return {
    app,
    settings,
    saveSettings: vi.fn(async () => {}),
    clearPlaybackProgress: vi.fn(async () => 0),
    applyVideoFocusMode: vi.fn(async () => {}),
    applyPodcastChapterMarkers: vi.fn(async () => {}),
    applyPodcastSleepTimerBand: vi.fn(async () => {}),
    podcastDownloadService: service,
    podcastDownloadRecords: records,
  };
}

async function renderTab(
  app: App,
  feeds: Feed[] = [podcastFeed()],
): Promise<{
  container: HTMLElement;
  service: PodcastDownloadService;
  records: PodcastDownloadRecordStore;
  cleanup: (() => void) | null;
}> {
  const container = document.body.createDiv();
  const settings = settingsWithFeeds(feeds);
  const records = new PodcastDownloadRecordStore(app);
  const service = new PodcastDownloadService(
    app,
    () => settings.media.podcastAudioFolder ?? folder,
    records,
  );
  const cleanup = renderMediaSettingsTab(
    container,
    createPlugin(app, settings, service, records) as never,
  );
  return { container, service, records, cleanup };
}

async function addAudio(
  app: App,
  path: string,
  content = "12345678",
): Promise<void> {
  const segments = path.split("/");
  segments.pop();
  let current = "";
  for (const segment of segments) {
    current = current ? `${current}/${segment}` : segment;
    if (!app.vault.getAbstractFileByPath(current)) {
      await app.vault.createFolder(current);
    }
  }
  const file = await app.vault.create(path, content);
  file.stat.size = content.length;
}

function heading(container: HTMLElement): HTMLElement | null {
  return (
    Array.from(
      container.querySelectorAll<HTMLElement>(
        ".setting-item.setting-item-heading",
      ),
    ).find(
      (candidate) =>
        candidate.querySelector(".setting-item-name")?.textContent ===
        "Downloaded podcasts",
    ) ?? null
  );
}

function tableRows(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      ".rss-dashboard-downloads-table .rss-dashboard-downloads-row",
    ),
  );
}

function summary(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>(
    ".rss-dashboard-downloads-summary",
  );
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("downloaded podcasts table", () => {
  it("puts the local-storage callout directly beneath the heading", async () => {
    const app = App.createMock();
    const { container } = await renderTab(app);

    const sectionHeading = heading(container);
    expect(sectionHeading).not.toBeNull();
    const callout = sectionHeading?.parentElement?.children[1];
    expect(callout?.textContent).toBe(
      "Downloaded podcast audio is stored in this vault and may not sync to your other devices.",
    );
  });

  it("explains the folder scope between the folder field and the table", async () => {
    const app = App.createMock();
    await addAudio(app, `${folder}/Example Show/a.mp3`);
    const { container } = await renderTab(app);

    const helper = container.querySelector<HTMLElement>(
      ".rss-dashboard-downloads-helper",
    );
    expect(helper?.textContent).toBe(
      "Changing this folder does not move existing downloads. Only audio files inside this folder appear in the table below.",
    );
    const folderField = Array.from(
      container.querySelectorAll<HTMLInputElement>("input[type='text']"),
    ).find((candidate) => candidate.value === folder);
    const table = container.querySelector(".rss-dashboard-downloads-table");
    expect(folderField).toBeDefined();
    expect(table).not.toBeNull();
    if (!helper || !folderField || !table) return;

    // Document order is the contract: the sentence sits between the field it
    // describes and the table it points at.
    expect(
      folderField.compareDocumentPosition(helper) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(
      helper.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("lists the audio files in the configured folder, grouped by feed", async () => {
    const app = App.createMock();
    await addAudio(app, expectedPodcastAudioPath(folder, episode));
    await addAudio(
      app,
      `${folder}/Retired Show/Old episode - 2025-01-02-abcdef12.mp3`,
    );
    await addAudio(app, `${folder}/Example Show/cover.jpg`);

    const { container } = await renderTab(app);

    const groups = Array.from(
      container.querySelectorAll<HTMLElement>(
        ".rss-dashboard-downloads-group-header",
      ),
    ).map((element) => element.textContent);
    expect(groups).toEqual([
      "Example Show1 episode · 8 B",
      "Retired Show1 episode · 8 B",
    ]);

    const titles = Array.from(
      container.querySelectorAll<HTMLElement>(".rss-dashboard-downloads-title"),
    ).map((element) => element.textContent);
    expect(titles).toEqual(["A useful episode", "Old episode"]);

    expect(summary(container)?.textContent).toBe(
      "2 files · 16 B in this folder",
    );
  });

  it("deletes a row with an undo while the file stays on disk", async () => {
    const app = App.createMock();
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    const { container, service } = await renderTab(app);

    const deleteButton =
      tableRows(container)[0].querySelector<HTMLButtonElement>("button");
    expect(deleteButton?.textContent).toBe("Delete");
    expect(deleteButton?.getAttribute("aria-label")).toBe(
      "Delete A useful episode audio",
    );

    deleteButton?.click();

    expect(service.isPathDeletionPending(path)).toBe(true);
    expect(app.vault.getAbstractFileByPath(path)).not.toBeNull();
    const undoButton =
      tableRows(container)[0].querySelector<HTMLButtonElement>("button");
    expect(undoButton?.textContent).toBe("Undo");
    expect(undoButton?.getAttribute("aria-label")).toBe(
      "Undo delete of A useful episode",
    );

    undoButton?.click();

    expect(service.isPathDeletionPending(path)).toBe(false);
    expect(
      tableRows(container)[0].querySelector<HTMLButtonElement>("button")
        ?.textContent,
    ).toBe("Delete");
  });

  it("shows a deletion queued from the episode controls", async () => {
    const app = App.createMock();
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    const { container, service } = await renderTab(app);

    await service.queueDeleteEpisode(episode);

    expect(
      tableRows(container)[0].querySelector<HTMLButtonElement>("button")
        ?.textContent,
    ).toBe("Undo");
  });

  it("stops following the service once the tab is closed", async () => {
    const app = App.createMock();
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    const { container, service, cleanup } = await renderTab(app);

    cleanup?.();
    await service.queueDeleteEpisode(episode);

    expect(
      tableRows(container)[0].querySelector<HTMLButtonElement>("button")
        ?.textContent,
    ).toBe("Delete");
  });

  it("says when the folder holds no audio yet", async () => {
    const app = App.createMock();
    await app.vault.createFolder(folder);
    const { container } = await renderTab(app);

    expect(
      container.querySelector(".rss-dashboard-downloads-table"),
    ).toBeNull();
    expect(container.textContent).toContain(
      "No podcast audio in this folder yet.",
    );
  });

  it("says when the folder does not exist yet", async () => {
    const app = App.createMock();
    const { container } = await renderTab(app);

    expect(container.textContent).toContain(
      "This folder does not exist yet. A download will create it.",
    );
  });

  it("reveals the rest of a long group on request", async () => {
    const app = App.createMock();
    for (let index = 0; index < PODCAST_DOWNLOAD_INITIAL_ROWS + 3; index += 1) {
      await addAudio(
        app,
        `${folder}/Example Show/episode-${String(index).padStart(3, "0")}.mp3`,
      );
    }
    const { container } = await renderTab(app);

    expect(tableRows(container)).toHaveLength(PODCAST_DOWNLOAD_INITIAL_ROWS);
    const reveal = container.querySelector<HTMLButtonElement>(
      ".rss-dashboard-downloads-reveal",
    );
    expect(reveal?.textContent).toBe(
      `Show all ${PODCAST_DOWNLOAD_INITIAL_ROWS + 3} episodes`,
    );

    reveal?.click();

    expect(tableRows(container)).toHaveLength(
      PODCAST_DOWNLOAD_INITIAL_ROWS + 3,
    );
    expect(
      container.querySelector(".rss-dashboard-downloads-reveal"),
    ).toBeNull();
  });

  it("re-lists when the podcast audio folder field is committed", async () => {
    const app = App.createMock();
    await addAudio(app, "Elsewhere/Show/episode.mp3");
    const { container } = await renderTab(app);
    expect(container.textContent).toContain(
      "This folder does not exist yet. A download will create it.",
    );

    const input = Array.from(
      container.querySelectorAll<HTMLInputElement>("input[type='text']"),
    ).find((candidate) => candidate.value === folder);
    expect(input).toBeDefined();
    if (!input) return;
    input.value = "Elsewhere";
    input.dispatchEvent(new Event("input"));

    // Typing commits the setting per keystroke, but the listing must not scan
    // the newly typed folder until the field is committed.
    expect(container.textContent).toContain(
      "This folder does not exist yet. A download will create it.",
    );

    input.dispatchEvent(new Event("change"));

    expect(
      container.querySelector(".rss-dashboard-downloads-table"),
    ).not.toBeNull();
    expect(summary(container)?.textContent).toBe("1 file · 8 B in this folder");
  });

  it("keeps keyboard focus on a group's reveal control across a refresh", async () => {
    const app = App.createMock();
    for (let index = 0; index < PODCAST_DOWNLOAD_INITIAL_ROWS + 2; index += 1) {
      await addAudio(
        app,
        `${folder}/Example Show/episode-${String(index).padStart(3, "0")}.mp3`,
      );
    }
    const { container, service } = await renderTab(app);
    const reveal = container.querySelector<HTMLButtonElement>(
      ".rss-dashboard-downloads-reveal",
    );
    reveal?.focus();
    expect(document.activeElement).toBe(reveal);

    // A download or a deletion elsewhere notifies every surface and this one
    // re-renders; the control the reader was on has to survive that.
    service.queueDeletePath(`${folder}/Example Show/episode-000.mp3`);

    expect(
      container.querySelector(".rss-dashboard-downloads-reveal"),
    ).not.toBeNull();
    expect(document.activeElement?.className).toContain(
      "rss-dashboard-downloads-reveal",
    );
  });
});

describe("downloaded podcasts inventory on the rendered table", () => {
  it("renders every file the inventory found", async () => {
    const app = App.createMock();
    await addAudio(app, `${folder}/One/a.mp3`);
    await addAudio(app, `${folder}/Two/b.mp3`);
    const inventory = buildPodcastDownloadInventory({
      folder,
      files: app.vault.getFiles().map((file) => ({
        path: file.path,
        size: file.stat?.size ?? 0,
      })),
      episodes: [],
    });

    const { container } = await renderTab(app);

    expect(inventory.fileCount).toBe(2);
    expect(
      container.querySelectorAll(".rss-dashboard-downloads-title"),
    ).toHaveLength(2);
  });
});
