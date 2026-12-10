import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import {
  PODCAST_DELETION_QUEUE_KEY,
  PodcastDeletionQueue,
} from "../../../src/services/podcast-deletion-queue";

const firstPath = "RSS Dashboard/Saved podcasts/Example Show/a.mp3";
const secondPath = "RSS Dashboard/Saved podcasts/Example Show/b.mp3";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("podcast deletion queue", () => {
  it("keeps queued paths across instances", () => {
    const app = App.createMock();
    const queue = new PodcastDeletionQueue(app);

    expect(queue.load()).toEqual([]);
    queue.save([firstPath, secondPath]);

    expect(queue.load()).toEqual([firstPath, secondPath]);
    expect(new PodcastDeletionQueue(app).load()).toEqual([
      firstPath,
      secondPath,
    ]);
  });

  it("drops a path once it is gone and clears an empty queue", () => {
    const app = App.createMock();
    const queue = new PodcastDeletionQueue(app);
    queue.save([firstPath, secondPath]);

    queue.save([secondPath]);
    expect(queue.load()).toEqual([secondPath]);

    queue.save([]);
    expect(queue.load()).toEqual([]);
  });

  it("normalises paths and never stores the same file twice", () => {
    const app = App.createMock();
    const queue = new PodcastDeletionQueue(app);

    queue.save([
      "/RSS Dashboard//Saved podcasts/Example Show/a.mp3",
      firstPath,
    ]);

    expect(queue.load()).toEqual([firstPath]);
  });

  it("ignores a stored value it cannot read instead of throwing", () => {
    const cases: Array<[unknown, string[]]> = [
      ["not a queue", []],
      [null, []],
      [42, []],
      [{ version: 99, paths: [firstPath] }, []],
      [{ version: 1, paths: "nope" }, []],
      [{ version: 1, paths: [42, null, firstPath] }, [firstPath]],
    ];

    for (const [stored, expected] of cases) {
      const app = App.createMock();
      app.saveLocalStorage(PODCAST_DELETION_QUEUE_KEY, stored);

      expect(new PodcastDeletionQueue(app).load()).toEqual(expected);
    }
  });
});
