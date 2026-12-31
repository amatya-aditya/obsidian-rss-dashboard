import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type FeedItem,
  type RssDashboardSettings,
} from "../../../src/types/types";
import { renderMediaPage } from "./render-media-page";
import { PodcastDownloadService } from "../../../src/services/podcast-download-service";
import { PodcastDownloadRecordStore } from "../../../src/services/podcast-download-records";
import {
  PODCAST_RETENTION_DAY_MS,
  PodcastDownloadRetention,
  PodcastKeptDownloadsStore,
} from "../../../src/services/podcast-download-retention";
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
  retention: PodcastDownloadRetention,
) {
  return {
    app,
    settings,
    isReadOnlyStorage:
      settings.storageMode === "legacy-json" ||
      settings.storageMode === "vault-shards",
    isStorageWriteBlocked:
      settings.storageMode === "legacy-json" ||
      settings.storageMode === "vault-shards",
    saveSettings: vi.fn(async () => {}),
    clearPlaybackProgress: vi.fn(async () => 0),
    applyVideoFocusMode: vi.fn(async () => {}),
    applyPodcastChapterMarkers: vi.fn(async () => {}),
    applyPodcastSleepTimerBand: vi.fn(async () => {}),
    podcastDownloadService: service,
    podcastDownloadRecords: records,
    podcastDownloadRetention: retention,
  };
}

async function renderTab(
  app: App,
  feeds: Feed[] = [podcastFeed()],
  clock: () => number = () => Date.now(),
  media: Partial<RssDashboardSettings["media"]> = {},
  storageMode: RssDashboardSettings["storageMode"] = "vault-shards-v2",
): Promise<{
  container: HTMLElement;
  settings: RssDashboardSettings;
  plugin: ReturnType<typeof createPlugin>;
  service: PodcastDownloadService;
  records: PodcastDownloadRecordStore;
  retention: PodcastDownloadRetention;
  cleanup: (() => void) | null;
}> {
  const container = document.body.createDiv();
  const settings = settingsWithFeeds(feeds);
  Object.assign(settings.media, media);
  settings.storageMode = storageMode;
  const records = new PodcastDownloadRecordStore(app);
  const service = new PodcastDownloadService(
    app,
    () => settings.media.podcastAudioFolder ?? folder,
    records,
  );
  const retention = new PodcastDownloadRetention({
    app,
    getFolder: () => settings.media.podcastAudioFolder ?? folder,
    getMedia: () => settings.media,
    records,
    downloads: service,
    isReadOnlyStorage: () =>
      settings.storageMode === "legacy-json" ||
      settings.storageMode === "vault-shards",
    now: clock,
  });
  const plugin = createPlugin(app, settings, service, records, retention);
  const cleanup = renderMediaPage(container, plugin as never);
  return {
    container,
    settings,
    plugin,
    service,
    records,
    retention,
    cleanup,
  };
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

function heading(container: HTMLElement, name: string): HTMLElement | null {
  return (
    Array.from(
      container.querySelectorAll<HTMLElement>(
        ".setting-item.setting-item-heading",
      ),
    ).find(
      (candidate) =>
        candidate.querySelector(".setting-item-name")?.textContent === name,
    ) ?? null
  );
}

function episodeRows(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      ".rss-dashboard-downloads-row--episode",
    ),
  );
}

function actionFor(
  container: HTMLElement,
  path: string,
): HTMLButtonElement | null {
  return (
    Array.from(
      container.querySelectorAll<HTMLButtonElement>("[data-downloads-path]"),
    ).find((button) => button.getAttribute("data-downloads-path") === path) ??
    null
  );
}

function checkboxFor(
  container: HTMLElement,
  path: string,
): HTMLInputElement | null {
  return (
    Array.from(
      container.querySelectorAll<HTMLInputElement>("[data-downloads-select]"),
    ).find((box) => box.getAttribute("data-downloads-select") === path) ?? null
  );
}

function summary(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>(
    ".rss-dashboard-downloads-summary",
  );
}

function selectionText(container: HTMLElement): string | null {
  return (
    container.querySelector<HTMLElement>(
      ".rss-dashboard-downloads-selection-text",
    )?.textContent ?? null
  );
}

function clickModalButton(label: string): void {
  const button = Array.from(
    document.querySelectorAll<HTMLButtonElement>(".modal-container button"),
  ).find((candidate) => candidate.textContent === label);
  button?.click();
}

/** Lets the confirmation promise chain resolve before the next assertion. */
function settle(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

beforeEach(() => {
  installObsidianDomPolyfills();
  document.body.empty();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("podcast downloads section", () => {
  it("puts the folder in its own section with the helper sentence", async () => {
    const app = App.createMock();
    const { container } = await renderTab(app);

    const folderHeading = heading(container, "Podcast downloads");
    expect(folderHeading).not.toBeNull();
    const field = Array.from(
      container.querySelectorAll<HTMLElement>(".setting-item"),
    ).find(
      (row) =>
        row.querySelector(".setting-item-name")?.textContent ===
        "Podcast audio folder",
    );
    expect(
      field?.querySelector("input[type='text']")?.getAttribute("value"),
    ).toBeNull();
    expect(field?.textContent).toContain(
      "Changing this folder does not move existing downloads. The table below lists the audio files in this folder, and episodes this device downloaded to other folders.",
    );
    expect(
      container.querySelectorAll(".rss-dashboard-downloads-callout"),
    ).toHaveLength(1);
  });

  it("puts the definition of Keep inside the note, as its second of three remarks", async () => {
    const app = App.createMock();
    const { container } = await renderTab(app);

    const listHeading = heading(container, "Downloaded podcasts");
    expect(listHeading).not.toBeNull();
    const note = container.querySelector(
      ".rss-dashboard-downloads-section",
    )?.firstElementChild;
    expect(note?.className).toContain("rss-dashboard-downloads-note");
    // One list, three remarks: a listener meets Keep where the other statements
    // about the list are, not on a line of its own above them (#1961).
    const remarks = Array.from(
      note?.querySelectorAll(
        ":scope > ul.rss-dashboard-downloads-remarks > li",
      ) ?? [],
    );
    expect(remarks).toHaveLength(3);
    expect(remarks.map((remark) => remark.className)).toEqual([
      "rss-dashboard-downloads-callout",
      "rss-dashboard-downloads-keep-help",
      "rss-dashboard-downloads-caveat",
    ]);
    expect(remarks[0].textContent).toBe(
      "Downloaded podcast audio is stored in this vault and may not sync to your other devices.",
    );
    const definition = remarks[1];
    expect(definition?.textContent).toBe(
      "Keep exempts an episode from automatic deletion; Delete still removes it.",
    );
    // Both are UI terms the line names, so both are set as such.
    expect(
      Array.from(definition?.querySelectorAll("strong") ?? []).map(
        (term) => term.textContent,
      ),
    ).toEqual(["Keep", "Delete"]);
    // The tally is a fact about the list, not a rule about it, so it is not a
    // fourth remark: it sits under the note, names the list's contents, and a
    // change to it is announced.
    expect(note?.querySelector(".rss-dashboard-downloads-summary")).toBeNull();
    const status = note?.nextElementSibling as HTMLElement | null;
    expect(status?.className).toBe("rss-dashboard-downloads-status");
    expect(status?.getAttribute("role")).toBe("status");
    expect(
      status?.querySelector(".rss-dashboard-downloads-summary"),
    ).not.toBeNull();
    expect(status?.nextElementSibling?.className).toBe(
      "rss-dashboard-downloads",
    );
  });

  it("renders the definition of Keep once, whatever the rule says (#1961)", async () => {
    const app = App.createMock();
    const { container } = await renderTab(app);

    // The rule is off by default, and Keep stays on every row anyway: a mark
    // made earlier outlives the toggle (ADR 0050), so the line explains it here.
    expect(
      container.querySelectorAll(".rss-dashboard-downloads-keep-help"),
    ).toHaveLength(1);

    switchToggle(retentionToggle(container)!, true);
    await settle();

    expect(
      container.querySelectorAll(".rss-dashboard-downloads-keep-help"),
    ).toHaveLength(1);
  });

  it("lists an episode whose folders differ from the setting and feed title only in case (#2139)", async () => {
    const app = App.createMock();
    // The file name cannot hold the colon, so only a match gives this title.
    const colonEpisode = { ...episode, title: "Part 1: a useful episode" };
    const fileName = expectedPodcastAudioPath(folder, colonEpisode)
      .split("/")
      .pop();
    await addAudio(app, `Podcasts/EXAMPLE show/${fileName}`);
    const { container } = await renderTab(
      app,
      [podcastFeed([colonEpisode])],
      undefined,
      {
        podcastAudioFolder: "podcasts",
      },
    );

    expect(summary(container)?.textContent).toBe(
      "Available on this device · 1 episode · 8 B",
    );
    expect(episodeRows(container)).toHaveLength(1);
    expect(container.textContent).toContain(colonEpisode.title);
  });

  it("keeps the remarks in one note and the tally out of it, above the list", async () => {
    const app = App.createMock();
    await addAudio(app, `${folder}/Example Show/a.mp3`);
    const { container } = await renderTab(app);

    const note = container.querySelector<HTMLElement>(
      ".rss-dashboard-downloads-note",
    );
    expect(note?.textContent).toContain(
      "Downloaded podcast audio is stored in this vault and may not sync to your other devices.",
    );
    expect(note?.textContent).not.toContain("Available on this device");
    expect(summary(container)?.textContent).toBe(
      "Available on this device · 1 episode · 8 B",
    );
    expect(note?.querySelector(".rss-dashboard-downloads-list")).toBeNull();
    expect(
      container.querySelector(".rss-dashboard-downloads-list"),
    ).not.toBeNull();
  });

  it("explains the sync caveat and links Obsidian's plans, without a byte limit", async () => {
    const app = App.createMock();
    const { container } = await renderTab(app);

    const caveat = container.querySelector<HTMLElement>(
      ".rss-dashboard-downloads-note .rss-dashboard-downloads-caveat",
    );
    expect(caveat?.textContent).toBe(
      "Obsidian Sync limits how large a single file can be, so a long episode may stay on this device. See Sync plans.",
    );
    const link = caveat?.querySelector("a");
    expect(link?.getAttribute("href")).toBe(
      "https://obsidian.md/help/sync/plans",
    );
    expect(link?.getAttribute("target")).toBe("_blank");
    // The limits belong to Obsidian's plans page, not to a number in the UI.
    expect(caveat?.textContent).not.toMatch(/\d+ ?(?:MB|GB)/);
  });
});

describe("downloaded podcasts list", () => {
  it("names each group by its visible label, never by an aria-label", async () => {
    const app = App.createMock();
    await addAudio(app, `${folder}/Example Show/a.mp3`);
    const { container } = await renderTab(app);

    const group = container.querySelector<HTMLElement>(
      "[data-downloads-group]",
    );
    expect(group?.getAttribute("role")).toBe("group");
    // Obsidian draws a tooltip from an aria-label, so a group must not carry
    // one; it names itself from the visible label instead.
    expect(group?.hasAttribute("aria-label")).toBe(false);
    const labelId = group?.getAttribute("aria-labelledby");
    expect(labelId).toBeTruthy();
    expect(container.querySelector(`#${labelId}`)?.textContent).toBe(
      "Example Show",
    );
  });

  it("summarises the folder in the mockup's words", async () => {
    const app = App.createMock();
    await addAudio(app, `${folder}/Example Show/a.mp3`);
    await addAudio(app, `${folder}/Example Show/b.mp3`);
    const { container } = await renderTab(app);

    expect(summary(container)?.textContent).toBe(
      "Available on this device · 2 episodes · 16 B",
    );
  });

  it("leads each row with the day it was published, then its title", async () => {
    const app = App.createMock();
    await addAudio(
      app,
      `${folder}/Example Show/Old episode - 2025-01-02-abcdef123456.mp3`,
    );
    const { container } = await renderTab(app);

    expect(
      episodeRows(container)[0].querySelector(
        ".rss-dashboard-downloads-name-text",
      )?.textContent,
    ).toBe("Jan 2 — Old episode");
  });

  // The title ellipsizes, so a row whose title does not fit the cell keeps the
  // whole text as its accessible name - which is also the hover tooltip Obsidian
  // draws (#1758). It hangs on the title span, not on the cell, so the
  // countdown beside it stays its own text.
  it("keeps the whole title on the row's name element as its accessible name", async () => {
    const app = App.createMock();
    await addAudio(
      app,
      `${folder}/Example Show/Old episode - 2025-01-02-abcdef123456.mp3`,
    );
    const { container } = await renderTab(app);

    const title = episodeRows(container)[0].querySelector(
      ".rss-dashboard-downloads-name-text",
    );
    expect(title?.textContent).toBe("Jan 2 — Old episode");
    expect(title?.getAttribute("aria-label")).toBe("Jan 2 — Old episode");
    // Obsidian draws its tooltip from aria-label; a title attribute would add a
    // second, browser-drawn popup beside it.
    expect(title?.hasAttribute("title")).toBe(false);
    expect(episodeRows(container)[0].hasAttribute("title")).toBe(false);
  });

  it("shows five rows per feed and reveals the rest on request", async () => {
    const app = App.createMock();
    for (let index = 0; index < PODCAST_DOWNLOAD_INITIAL_ROWS + 3; index += 1) {
      await addAudio(
        app,
        `${folder}/Example Show/episode-${String(index).padStart(3, "0")}.mp3`,
      );
    }
    const { container } = await renderTab(app);

    expect(episodeRows(container)).toHaveLength(PODCAST_DOWNLOAD_INITIAL_ROWS);
    const reveal = container.querySelector<HTMLButtonElement>(
      ".rss-dashboard-downloads-reveal",
    );
    expect(reveal?.textContent).toBe(
      `Show all ${PODCAST_DOWNLOAD_INITIAL_ROWS + 3} episodes`,
    );

    reveal?.click();

    expect(episodeRows(container)).toHaveLength(
      PODCAST_DOWNLOAD_INITIAL_ROWS + 3,
    );
    expect(
      container.querySelector(".rss-dashboard-downloads-reveal"),
    ).toBeNull();
  });

  it("collapses a feed with its chevron and expands it again", async () => {
    const app = App.createMock();
    await addAudio(app, `${folder}/Example Show/a.mp3`);
    await addAudio(app, `${folder}/Other Show/b.mp3`);
    const { container } = await renderTab(app);
    expect(episodeRows(container)).toHaveLength(2);

    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-downloads-directory="Example Show"]',
    );
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");

    toggle?.click();

    expect(
      container
        .querySelector('[data-downloads-directory="Example Show"]')
        ?.getAttribute("aria-expanded"),
    ).toBe("false");
    expect(episodeRows(container)).toHaveLength(1);

    container
      .querySelector<HTMLButtonElement>(
        '[data-downloads-directory="Example Show"]',
      )
      ?.click();
    expect(episodeRows(container)).toHaveLength(2);
  });

  it("deletes one file with an undo while it stays on disk", async () => {
    const app = App.createMock();
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    const { container, service } = await renderTab(app);

    const deleteButton = actionFor(container, path);
    expect(deleteButton?.textContent).toBe("Delete");
    expect(deleteButton?.getAttribute("class")).toContain("is-destructive");
    expect(deleteButton?.getAttribute("aria-label")).toBe(
      "Delete A useful episode audio",
    );

    deleteButton?.click();

    expect(service.isPathDeletionPending(path)).toBe(true);
    expect(app.vault.getAbstractFileByPath(path)).not.toBeNull();
    expect(actionFor(container, path)?.textContent).toBe("Undo");
    expect(actionFor(container, path)?.getAttribute("class")).not.toContain(
      "is-destructive",
    );

    actionFor(container, path)?.click();

    expect(service.isPathDeletionPending(path)).toBe(false);
    expect(actionFor(container, path)?.textContent).toBe("Delete");
  });

  it("selects rows and deletes every selected file at once", async () => {
    const app = App.createMock();
    const first = expectedPodcastAudioPath(folder, episode);
    const second = `${folder}/Example Show/Old episode - 2025-01-02-abcdef123456.mp3`;
    await addAudio(app, first);
    await addAudio(app, second);
    const { container, service } = await renderTab(app);

    expect(
      container.querySelector<HTMLElement>(".rss-dashboard-downloads-selection")
        ?.hidden,
    ).toBe(true);

    checkboxFor(container, first)!.click();
    checkboxFor(container, second)!.click();

    expect(selectionText(container)).toBe("2 selected · 16 B");
    expect(
      container.querySelector<HTMLElement>(".rss-dashboard-downloads-selection")
        ?.hidden,
    ).toBe(false);

    container
      .querySelector<HTMLButtonElement>("[data-downloads-delete-selected]")
      ?.click();
    clickModalButton("Delete selected");
    await settle();

    expect(service.isPathDeletionPending(first)).toBe(true);
    expect(service.isPathDeletionPending(second)).toBe(true);
    expect(actionFor(container, first)?.textContent).toBe("Undo");
    expect(actionFor(container, second)?.textContent).toBe("Undo");
    expect(selectionText(container)).toBe("0 selected · 0 B");
    expect(
      container.querySelector<HTMLElement>(".rss-dashboard-downloads-selection")
        ?.hidden,
    ).toBe(true);
  });

  it("asks before deleting a selection, naming the count and the size", async () => {
    const app = App.createMock();
    const first = expectedPodcastAudioPath(folder, episode);
    const second = `${folder}/Example Show/b.mp3`;
    await addAudio(app, first);
    await addAudio(app, second);
    const { container, service } = await renderTab(app);

    checkboxFor(container, first)!.click();
    checkboxFor(container, second)!.click();
    container
      .querySelector<HTMLButtonElement>("[data-downloads-delete-selected]")
      ?.click();

    const dialog = document.querySelector(
      ".rss-dashboard-confirm-preview, .modal-container",
    );
    const text = document.body.textContent ?? "";
    expect(dialog).not.toBeNull();
    expect(text).toContain("2 selected episodes (16 B)");
    expect(text).toContain("Delete selected podcast audio?");

    clickModalButton("Cancel");
    await settle();

    expect(service.pendingDeletePaths()).toEqual([]);
    expect(selectionText(container)).toBe("2 selected · 16 B");
    expect(app.vault.getAbstractFileByPath(first)).not.toBeNull();
  });

  it("selects a whole feed from its group checkbox", async () => {
    const app = App.createMock();
    await addAudio(app, `${folder}/Example Show/a.mp3`);
    await addAudio(app, `${folder}/Example Show/b.mp3`);
    const { container } = await renderTab(app);

    const groupCheckbox = () =>
      container.querySelector<HTMLInputElement>(
        ".rss-dashboard-downloads-row--group .rss-dashboard-downloads-checkbox",
      );
    groupCheckbox()!.click();

    expect(selectionText(container)).toBe("2 selected · 16 B");
    expect(
      checkboxFor(container, `${folder}/Example Show/a.mp3`)?.checked,
    ).toBe(true);

    groupCheckbox()!.click();
    expect(selectionText(container)).toBe("0 selected · 0 B");
  });

  it("forgets a tick whose file disappeared before the bulk action", async () => {
    const app = App.createMock();
    const path = `${folder}/Example Show/a.mp3`;
    await addAudio(app, path);
    await addAudio(app, `${folder}/Example Show/b.mp3`);
    const { container } = await renderTab(app);

    checkboxFor(container, path)!.click();
    expect(selectionText(container)).toBe("1 selected · 8 B");

    // The file leaves outside the plugin; the next render drops its tick so the
    // bulk action can never hand a missing path to the trash.
    await app.vault.delete(app.vault.getAbstractFileByPath(path)!);
    const toggle = () =>
      container.querySelector<HTMLButtonElement>(
        '[data-downloads-directory="Example Show"]',
      );
    toggle()!.click();
    expect(selectionText(container)).toBe("0 selected · 0 B");
    toggle()!.click();
    expect(episodeRows(container)).toHaveLength(1);
  });

  it("shows a deletion queued from the episode controls", async () => {
    const app = App.createMock();
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    const { container, service } = await renderTab(app);

    await service.queueDeleteEpisode(episode);

    expect(actionFor(container, path)?.textContent).toBe("Undo");
  });

  it("stops following the service once the tab is closed", async () => {
    const app = App.createMock();
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    const { container, service, cleanup } = await renderTab(app);

    cleanup?.();
    await service.queueDeleteEpisode(episode);

    expect(actionFor(container, path)?.textContent).toBe("Delete");
  });

  it("says when the folder holds no audio yet", async () => {
    const app = App.createMock();
    await app.vault.createFolder(folder);
    const { container } = await renderTab(app);

    expect(container.querySelector(".rss-dashboard-downloads-list")).toBeNull();
    expect(summary(container)?.textContent).toBe(
      "No podcast audio in this folder yet.",
    );
  });

  it("says when the folder does not exist yet", async () => {
    const app = App.createMock();
    const { container } = await renderTab(app);

    expect(summary(container)?.textContent).toBe(
      "This folder does not exist yet. A download will create it.",
    );
    expect(
      container.querySelector(".rss-dashboard-downloads-note")?.textContent,
    ).not.toContain("This folder does not exist yet.");
  });

  it("re-lists when the podcast audio folder field is committed", async () => {
    const app = App.createMock();
    await addAudio(app, "Elsewhere/Show/episode.mp3");
    const { container } = await renderTab(app);
    expect(summary(container)?.textContent).toBe(
      "This folder does not exist yet. A download will create it.",
    );

    const input = Array.from(
      container.querySelectorAll<HTMLInputElement>("input[type='text']"),
    ).find((candidate) => candidate.value === folder);
    expect(input).toBeDefined();
    if (!input) return;
    input.value = "Elsewhere";
    input.dispatchEvent(new Event("input"));

    // Typing commits the setting per keystroke, but the listing must not read
    // the newly typed folder until the field is committed.
    expect(summary(container)?.textContent).toBe(
      "This folder does not exist yet. A download will create it.",
    );

    input.dispatchEvent(new Event("change"));

    expect(summary(container)?.textContent).toBe(
      "Available on this device · 1 episode · 8 B",
    );
  });
});

describe("downloaded podcasts inventory on the rendered list", () => {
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
    expect(episodeRows(container)).toHaveLength(2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Automatic deletion of old downloads (#1915)
// ─────────────────────────────────────────────────────────────────────────────

const retentionNow = Date.parse("2026-06-01T00:00:00.000Z");
const retentionDay = PODCAST_RETENTION_DAY_MS;

function settingRow(container: HTMLElement, name: string): HTMLElement | null {
  return (
    Array.from(container.querySelectorAll<HTMLElement>(".setting-item")).find(
      (row) => row.querySelector(".setting-item-name")?.textContent === name,
    ) ?? null
  );
}

function retentionToggle(container: HTMLElement): HTMLInputElement | null {
  return (
    settingRow(
      container,
      "Automatically delete downloads",
    )?.querySelector<HTMLInputElement>("input[type='checkbox']") ?? null
  );
}

function daysField(container: HTMLElement): HTMLInputElement | null {
  return (
    settingRow(
      container,
      "Days to keep downloads",
    )?.querySelector<HTMLInputElement>("input") ?? null
  );
}

function countdownFor(container: HTMLElement, path: string): string | null {
  return (
    container.querySelector<HTMLElement>(
      `[data-downloads-row="${path}"] .rss-dashboard-downloads-countdown`,
    )?.textContent ?? null
  );
}

function keepFor(
  container: HTMLElement,
  path: string,
): HTMLButtonElement | null {
  return (
    Array.from(
      container.querySelectorAll<HTMLButtonElement>("[data-downloads-keep]"),
    ).find((button) => button.getAttribute("data-downloads-keep") === path) ??
    null
  );
}

/** Flips a settings checkbox the way the host does: checked, then `change`. */
function switchToggle(toggle: HTMLInputElement, on: boolean): void {
  toggle.checked = on;
  toggle.dispatchEvent(new Event("change"));
}

/** Types a value and commits the field the way blur or Enter does. */
function commitDays(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input"));
  input.dispatchEvent(new Event("change"));
}

/** Writes this device's download time the way a completed download does. */
function recordDownload(app: App, path: string, at: number): void {
  const records = new PodcastDownloadRecordStore(app);
  records.record(path, at);
}

describe("podcast download retention settings", () => {
  it("offers automatic deletion off by default, with the days field disabled", async () => {
    const app = App.createMock();
    const { container, settings } = await renderTab(
      app,
      [podcastFeed()],
      () => retentionNow,
    );

    const toggle = retentionToggle(container);
    expect(toggle).not.toBeNull();
    expect(toggle?.closest("label")?.classList.contains("is-enabled")).toBe(
      false,
    );
    expect(settings.media.podcastDownloadAutoDelete).toBe(false);
    // Off is the only way to disable the rule, so the window is still stored.
    expect(settings.media.podcastDownloadRetentionDays).toBe(30);
    expect(daysField(container)?.disabled).toBe(true);
    expect(
      settingRow(container, "Days to keep downloads")?.textContent,
    ).toContain("Automatically delete downloads is off.");
    expect(
      settingRow(container, "Automatically delete downloads")?.textContent,
    ).toContain("never deleted automatically");
  });

  it("disables retention controls and ignores changes while read-only", async () => {
    const app = App.createMock();
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    const { container, settings } = await renderTab(
      app,
      [podcastFeed()],
      () => retentionNow,
      { podcastDownloadAutoDelete: false },
      "legacy-json",
    );

    expect(retentionToggle(container)?.closest(".is-disabled")).not.toBeNull();
    expect(daysField(container)?.disabled).toBe(true);
    expect(keepFor(container, path)?.disabled).toBe(false);

    switchToggle(retentionToggle(container)!, true);
    commitDays(daysField(container)!, "90");
    keepFor(container, path)?.click();
    await settle();

    expect(settings.media.podcastDownloadAutoDelete).toBe(false);
    expect(settings.media.podcastDownloadRetentionDays).toBe(30);
    expect(new PodcastKeptDownloadsStore(app).isKept(path)).toBe(false);
  });

  it("enables the days field once the rule is on, keeping the stored window", async () => {
    const app = App.createMock();
    const { container, settings } = await renderTab(
      app,
      [podcastFeed()],
      () => retentionNow,
    );

    switchToggle(retentionToggle(container)!, true);
    await settle();

    expect(settings.media.podcastDownloadAutoDelete).toBe(true);
    expect(daysField(container)?.disabled).toBe(false);
    expect(daysField(container)?.value).toBe("30");

    switchToggle(retentionToggle(container)!, false);
    await settle();

    expect(settings.media.podcastDownloadAutoDelete).toBe(false);
    expect(daysField(container)?.disabled).toBe(true);
  });

  it("clamps the window to 1-365 days and restores a blank or unreadable entry", async () => {
    const app = App.createMock();
    const { container, settings } = await renderTab(
      app,
      [podcastFeed()],
      () => retentionNow,
    );
    switchToggle(retentionToggle(container)!, true);
    await settle();

    commitDays(daysField(container)!, "0");
    await settle();
    expect(settings.media.podcastDownloadRetentionDays).toBe(1);

    commitDays(daysField(container)!, "1000");
    await settle();
    expect(settings.media.podcastDownloadRetentionDays).toBe(365);
    expect(daysField(container)?.value).toBe("365");

    commitDays(daysField(container)!, "45");
    await settle();
    expect(settings.media.podcastDownloadRetentionDays).toBe(45);

    commitDays(daysField(container)!, "");
    await settle();
    expect(settings.media.podcastDownloadRetentionDays).toBe(45);
    expect(daysField(container)?.value).toBe("45");

    commitDays(daysField(container)!, "soon");
    await settle();
    expect(settings.media.podcastDownloadRetentionDays).toBe(45);
    expect(daysField(container)?.value).toBe("45");
  });

  it("expires what is already old when the rule is turned on", async () => {
    const app = App.createMock();
    const old = expectedPodcastAudioPath(folder, episode);
    const fresh = `${folder}/Example Show/fresh episode.mp3`;
    await addAudio(app, old);
    await addAudio(app, fresh);
    recordDownload(app, old, retentionNow - 40 * retentionDay);
    recordDownload(app, fresh, retentionNow - 2 * retentionDay);
    const { container, service } = await renderTab(
      app,
      [podcastFeed()],
      () => retentionNow,
    );

    switchToggle(retentionToggle(container)!, true);
    await settle();

    expect(service.isPathDeletionPending(old)).toBe(true);
    expect(service.isPathDeletionPending(fresh)).toBe(false);
    // The automatic queue keeps the same neutral Undo a manual delete has.
    expect(actionFor(container, old)?.textContent).toBe("Undo");
  });
});

describe("downloaded podcasts list under a retention rule", () => {
  it("shows a new download whose endpoint suffix is resolved from its MIME type", async () => {
    const app = App.createMock();
    const item: FeedItem = {
      ...episode,
      audioUrl: "https://cdn.example.com/episode.php",
      enclosure: {
        url: "https://cdn.example.com/episode.php",
        type: "audio/mpeg",
        length: "1024",
      },
    };
    const path = expectedPodcastAudioPath(folder, item);
    await addAudio(app, path);
    recordDownload(app, path, retentionNow - 27 * retentionDay);

    const { container } = await renderTab(
      app,
      [podcastFeed([item])],
      () => retentionNow,
      { podcastDownloadAutoDelete: true },
    );

    expect(path).toMatch(/\.mp3$/);
    expect(actionFor(container, path)?.textContent).toBe("Delete");
    expect(countdownFor(container, path)).toBe("3 days left");
  });

  it("shows a recorded legacy path and omits an unrelated endpoint file", async () => {
    const app = App.createMock();
    const legacyPath = `${folder}/Renamed Show/old episode.php`;
    const unrelatedPath = `${folder}/Renamed Show/notes.php`;
    await addAudio(app, legacyPath);
    await addAudio(app, unrelatedPath);
    recordDownload(app, legacyPath, retentionNow - 27 * retentionDay);

    const { container } = await renderTab(app, [], () => retentionNow, {
      podcastDownloadAutoDelete: true,
    });

    expect(actionFor(container, legacyPath)?.textContent).toBe("Delete");
    expect(countdownFor(container, legacyPath)).toBe("3 days left");
    expect(actionFor(container, unrelatedPath)).toBeNull();
  });

  it("shows the remaining time beside the title of a recorded episode", async () => {
    const app = App.createMock();
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    recordDownload(app, path, retentionNow - 27 * retentionDay);

    const { container } = await renderTab(
      app,
      [podcastFeed()],
      () => retentionNow,
      { podcastDownloadAutoDelete: true },
    );

    expect(countdownFor(container, path)).toBe("3 days left");
    // The title keeps its own cell, so the countdown never displaces it.
    expect(
      container.querySelector(
        `[data-downloads-row="${path}"] .rss-dashboard-downloads-name-text`,
      )?.textContent,
    ).toContain("A useful episode");
  });

  it("says nothing about a row this device did not download", async () => {
    const app = App.createMock();
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);

    const { container } = await renderTab(
      app,
      [podcastFeed()],
      () => retentionNow,
      { podcastDownloadAutoDelete: true },
    );

    expect(countdownFor(container, path)).toBeNull();
  });

  it("shows no countdown at all while the rule is off", async () => {
    const app = App.createMock();
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    recordDownload(app, path, retentionNow - 27 * retentionDay);

    const { container } = await renderTab(
      app,
      [podcastFeed()],
      () => retentionNow,
    );

    expect(countdownFor(container, path)).toBeNull();
  });

  it("marks an episode kept from its row and quiets its countdown", async () => {
    const app = App.createMock();
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    recordDownload(app, path, retentionNow - 27 * retentionDay);
    const { container } = await renderTab(
      app,
      [podcastFeed()],
      () => retentionNow,
      { podcastDownloadAutoDelete: true },
    );

    expect(keepFor(container, path)?.textContent).toBe("Keep");
    expect(keepFor(container, path)?.getAttribute("aria-label")).toBe(
      "Keep A useful episode",
    );
    expect(countdownFor(container, path)).toBe("3 days left");

    keepFor(container, path)?.click();

    expect(keepFor(container, path)?.textContent).toBe("Kept");
    expect(keepFor(container, path)?.getAttribute("class")).toContain(
      "is-muted",
    );
    expect(keepFor(container, path)?.getAttribute("aria-label")).toBe(
      "Stop keeping A useful episode",
    );
    expect(countdownFor(container, path)).toBeNull();
    // The mark is this device's, so it is stored beside the download times.
    expect(new PodcastKeptDownloadsStore(app).isKept(path)).toBe(true);

    keepFor(container, path)?.click();

    expect(keepFor(container, path)?.textContent).toBe("Keep");
    expect(countdownFor(container, path)).toBe("3 days left");
  });

  it("never queues a kept episode, but still lists, counts and deletes it", async () => {
    const app = App.createMock();
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    recordDownload(app, path, retentionNow - 400 * retentionDay);
    const { container, service } = await renderTab(
      app,
      [podcastFeed()],
      () => retentionNow,
    );
    keepFor(container, path)?.click();

    switchToggle(retentionToggle(container)!, true);
    await settle();

    expect(service.pendingDeletePaths()).toEqual([]);
    expect(episodeRows(container)).toHaveLength(1);

    // Keep exempts from automatic deletion only: the manual paths still work.
    checkboxFor(container, path)!.click();
    expect(selectionText(container)).toBe("1 selected · 8 B");
    container
      .querySelector<HTMLButtonElement>("[data-downloads-delete-selected]")
      ?.click();
    clickModalButton("Delete selected");
    await settle();

    expect(service.isPathDeletionPending(path)).toBe(true);
  });

  it("returns focus to the Keep control after it flips, never to Delete", async () => {
    const app = App.createMock();
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    recordDownload(app, path, retentionNow - 27 * retentionDay);
    const { container } = await renderTab(
      app,
      [podcastFeed()],
      () => retentionNow,
      { podcastDownloadAutoDelete: true },
    );

    keepFor(container, path)?.focus();
    keepFor(container, path)?.click();

    // A second Enter must flip the mark back, not reach Delete beside it.
    expect(document.activeElement).toBe(keepFor(container, path));
    expect(keepFor(container, path)?.textContent).toBe("Kept");
  });

  it("trashes an automatically queued file when the session closes, and forgets its age", async () => {
    const app = App.createMock();
    const path = expectedPodcastAudioPath(folder, episode);
    await addAudio(app, path);
    recordDownload(app, path, retentionNow - 40 * retentionDay);
    const { container, service } = await renderTab(
      app,
      [podcastFeed()],
      () => retentionNow,
    );

    switchToggle(retentionToggle(container)!, true);
    await settle();
    expect(service.isPathDeletionPending(path)).toBe(true);

    await service.flushPendingDeletions();

    expect(app.vault.getAbstractFileByPath(path)).toBeNull();
    expect(
      new PodcastDownloadRecordStore(app).getDownloadedAt(path),
    ).toBeNull();
  });
});
