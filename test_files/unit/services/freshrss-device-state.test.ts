import { describe, expect, it } from "vitest";
import type { App } from "obsidian";
import { FreshRssDeviceState } from "../../../src/services/freshrss-device-state";

const scope = { endpoint: "https://reader.test", remoteUserId: "user" };
const PATH = "device-local/freshrss-unsent-device.json";
const change = {
  feedId: "feed",
  guid: "guid",
  field: "read",
  value: true,
} as const;

function open(files: Map<string, string>, writes: string[] = []) {
  const adapter = {
    exists: async (path: string) => files.has(path),
    read: async (path: string) => files.get(path) ?? "",
    write: async (path: string, contents: string) => {
      writes.push(path);
      files.set(path, contents);
    },
    mkdir: async () => undefined,
    remove: async (path: string) => {
      files.delete(path);
    },
    rename: async (from: string, to: string) => {
      files.set(to, files.get(from) ?? "");
      files.delete(from);
    },
  };
  return new FreshRssDeviceState(
    adapter as unknown as App["vault"]["adapter"],
    { folder: "device-local", deviceId: "device" },
  );
}

describe("FreshRSS device state", () => {
  it("shows a change at once when the list is loaded, before the file is written", async () => {
    const state = open(new Map());
    await state.listUnsent(scope);

    const recorded = state.recordChanges(scope, [change]);

    expect([...state.peekUnsent(scope).values()]).toMatchObject([change]);
    await recorded;
  });

  it("covers a burst of changes with few writes and loses none", async () => {
    const files = new Map<string, string>();
    const writes: string[] = [];
    const state = open(files, writes);
    await state.listUnsent(scope);

    await Promise.all(
      Array.from({ length: 50 }, (_, index) =>
        state.recordChanges(scope, [{ ...change, guid: `guid-${index}` }]),
      ),
    );

    expect(writes.length).toBeLessThan(5);
    expect(await open(files).listUnsent(scope)).toHaveLength(50);
  });

  it("does not remove a change the user made again since it was sent", async () => {
    const state = open(new Map());
    await state.recordChanges(scope, [change]);
    const sent = await state.listUnsent(scope);
    await state.recordChanges(scope, [{ ...change, value: false }]);

    await state.removeUnsent(scope, sent);

    expect(await state.listUnsent(scope)).toMatchObject([{ value: false }]);
  });

  it("puts the earlier change back when a newer one is undone", async () => {
    const state = open(new Map());
    await state.recordChanges(scope, [change]);
    const undo = await state.recordChanges(scope, [
      { ...change, value: false },
    ]);

    await undo();

    expect(await state.listUnsent(scope)).toMatchObject([{ value: true }]);
  });

  it("recovers the list when a rewrite stopped before its last step", async () => {
    const files = new Map<string, string>();
    await open(files).recordChanges(scope, [change]);
    files.set(`${PATH}.tmp`, files.get(PATH)!);
    files.delete(PATH);

    expect(await open(files).listUnsent(scope)).toHaveLength(1);
  });

  it("keeps a copy of a damaged list and goes on", async () => {
    const files = new Map([[PATH, ""]]);
    const state = open(files);

    await state.recordChanges(scope, [change]);

    expect([...files.keys()].some((path) => path.includes("unreadable"))).toBe(
      true,
    );
    expect(await open(files).listUnsent(scope)).toHaveLength(1);
  });

  it("ignores a seen state of another account or an earlier time", async () => {
    const state = open(new Map());
    const seen = new Map([["1", { unread: true, starred: false }]]);
    await state.writeSeen(scope, 5, seen);

    expect(await state.readSeen(scope, 5)).toEqual(seen);
    expect(await state.readSeen(scope, 6)).toBeNull();
    expect(
      await state.readSeen({ ...scope, remoteUserId: "other" }, 5),
    ).toBeNull();
  });
});
