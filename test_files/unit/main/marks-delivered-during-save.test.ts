/**
 * @vitest-environment jsdom
 * Sync delivers `user-state.json` after a save removed the old file and before
 * it moved the new one into place (#2286).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as obsidian from "obsidian";
import {
  type Device,
  feed,
  FOLDER,
  SETTLE_MS,
  sharedFiles,
  startDevice,
  syncUntilQuiet,
} from "./two-device-sync";

const MARKS_PATH = `${FOLDER}/user-state.json`;

describe("marks that arrive while this device saves its own (#2286)", () => {
  let a: Device;
  let b: Device;
  let notice: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    a = await startDevice();
    b = await startDevice(sharedFiles(a.files));
    vi.useFakeTimers();
    await mark(a, "feed-x", { read: true });
    await syncUntilQuiet(a, b);
    notice = vi.spyOn(obsidian, "Notice");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function mark(
    { plugin }: Device,
    id: string,
    change: { read?: boolean; starred?: boolean },
  ): Promise<void> {
    await plugin.updateArticle(`guid-${id}`, feed(id).url, change);
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
  }

  /** Puts `content` in place each time `device` has removed its marks file. */
  function deliverDuringSave(
    device: Device,
    content: string,
    times: number,
  ): () => number {
    const { adapter } = device.app.vault;
    const remove = adapter.remove.bind(adapter);
    const rename = adapter.rename.bind(adapter);
    let delivered = 0;
    vi.spyOn(adapter, "remove").mockImplementation(async (path) => {
      await remove(path);
      if (path !== MARKS_PATH || delivered >= times) return;
      delivered += 1;
      device.files.set(MARKS_PATH, content);
      device.synced.set(MARKS_PATH, content);
    });
    vi.spyOn(adapter, "rename").mockImplementation(async (from, to) => {
      if (device.files.has(to)) {
        throw new Error("Destination file already exists!");
      }
      await rename(from, to);
    });
    return () => delivered;
  }

  function marksFile({ files }: Device): string {
    return files.get(MARKS_PATH) ?? "";
  }

  function marksOf({ plugin }: Device): string[] {
    return plugin.settings.feeds.map(
      ({ feedId, items: [item] }) =>
        `${feedId}${item?.read ? " read" : ""}${item?.starred ? " starred" : ""}`,
    );
  }

  it("saves the marks of both devices without a message", async () => {
    await mark(b, "feed-y", { read: true });
    const delivered = deliverDuringSave(a, marksFile(b), 1);

    await mark(a, "feed-x", { starred: true });

    expect(delivered()).toBe(1);
    expect(notice).not.toHaveBeenCalled();
    const { states } = JSON.parse(marksFile(a)) as {
      states: Record<string, { read: boolean; starred: boolean }>;
    };
    expect(states["feed-x:guid-feed-x"]).toMatchObject({
      read: true,
      starred: true,
    });
    expect(states["feed-y:guid-feed-y"]).toMatchObject({ read: true });
    expect(marksOf(a)).toEqual(["feed-x read starred", "feed-y read"]);

    expect(await syncUntilQuiet(a, b)).toBe(true);
    expect(marksOf(b)).toEqual(marksOf(a));
  });

  it("takes in a mark that the other device removed", async () => {
    await mark(b, "feed-x", { read: false });
    deliverDuringSave(a, marksFile(b), 1);

    await mark(a, "feed-y", { starred: true });

    expect(marksOf(a)).toEqual(["feed-x", "feed-y starred"]);
    expect(await syncUntilQuiet(a, b)).toBe(true);
    expect(marksOf(b)).toEqual(marksOf(a));
  });

  it("reports the failure when a file arrives at every attempt", async () => {
    await mark(b, "feed-y", { read: true });
    const delivered = deliverDuringSave(a, marksFile(b), Infinity);

    await mark(a, "feed-x", { starred: true });

    expect(delivered()).toBe(3);
    expect(notice).toHaveBeenCalledTimes(1);
    expect(marksFile(a)).toBe(marksFile(b));
    expect(marksOf(a)).toEqual(["feed-x read starred", "feed-y read"]);
  });
});
