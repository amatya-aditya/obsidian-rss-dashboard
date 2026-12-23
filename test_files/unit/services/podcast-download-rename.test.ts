import { describe, expect, it } from "vitest";
import { App } from "obsidian";
import { PodcastDownloadRecordStore } from "../../../src/services/podcast-download-records";
import { PodcastKeptDownloadsStore } from "../../../src/services/podcast-download-retention";
import { PodcastDownloadService } from "../../../src/services/podcast-download-service";
import { PodcastDeletionQueue } from "../../../src/services/podcast-deletion-queue";
import { renamedVaultPath } from "../../../src/services/podcast-download-rename";

const show = "Podcasts/Show";
const episode = `${show}/One.mp3`;
const neighbor = "Podcasts/Show two/Two.mp3";

describe("podcast downloads across vault renames (#2153)", () => {
  it("moves a file, a folder and a case-only rename, but not a neighbor", () => {
    expect(renamedVaultPath(episode, episode, "a.mp3")).toBe("a.mp3");
    expect(renamedVaultPath(episode, show, "Podcasts/show")).toBe(
      "Podcasts/show/One.mp3",
    );
    expect(renamedVaultPath(neighbor, show, "Other")).toBeNull();
  });

  it("keeps the download time, Keep mark and queued deletion", async () => {
    const app = new App();
    await app.vault.createFolder("Podcasts");
    await app.vault.createFolder("Podcasts/Renamed");
    await app.vault.create("Podcasts/Renamed/One.mp3", "x");
    const records = new PodcastDownloadRecordStore(app);
    const kept = new PodcastKeptDownloadsStore(app);
    records.record(episode, 5);
    records.record(neighbor, 7);
    kept.setKept(episode, true);
    new PodcastDeletionQueue(app).save([episode]);
    const service = new PodcastDownloadService(
      app,
      () => "Podcasts",
      records,
      new PodcastDeletionQueue(app),
    );

    records.followRename(show, "Podcasts/Renamed");
    kept.followRename(show, "Podcasts/Renamed");
    service.followRename(show, "Podcasts/Renamed");

    const reloaded = new PodcastDownloadRecordStore(app);
    expect(reloaded.getDownloadedAt("Podcasts/Renamed/One.mp3")).toBe(5);
    expect(reloaded.getDownloadedAt(episode)).toBeNull();
    expect(reloaded.getDownloadedAt(neighbor)).toBe(7);
    expect(new PodcastKeptDownloadsStore(app).keptPaths()).toEqual([
      "Podcasts/Renamed/One.mp3",
    ]);
    expect(new PodcastDeletionQueue(app).load()).toEqual([
      "Podcasts/Renamed/One.mp3",
    ]);
    expect(service.undoDeletePath("Podcasts/Renamed/One.mp3")).toBe(true);
  });

  it("does not delete a queued file that was moved out of the podcast folder", () => {
    const app = new App();
    new PodcastDeletionQueue(app).save([episode, neighbor]);
    const service = new PodcastDownloadService(
      app,
      () => "Podcasts",
      undefined,
      new PodcastDeletionQueue(app),
    );

    service.followRename(episode, "Podcasts to keep/One.mp3");

    expect(new PodcastDeletionQueue(app).load()).toEqual([neighbor]);
  });
});
