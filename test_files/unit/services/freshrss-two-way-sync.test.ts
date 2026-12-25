/**
 * Two-way sync of read and starred articles (#2264), driven through whole
 * refreshes against a small FreshRSS stand-in that keeps article states.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { DEFAULT_SETTINGS, type FeedItem } from "../../../src/types/types";
import {
  planFirstExchange,
  type FreshRssFirstExchangePlan,
} from "../../../src/services/freshrss-article-state-exchange";
import type { FreshRssHttpClient } from "../../../src/services/freshrss-connection-service";
import type { FreshRssSidecarFile } from "../../../src/services/freshrss-connection-scope-repository";
import {
  FreshRssDeviceState,
  type FreshRssStateChange,
} from "../../../src/services/freshrss-device-state";
import { FreshRssSyncClient } from "../../../src/services/freshrss-sync-client";
import { FreshRssSyncCoordinator } from "../../../src/services/freshrss-sync-coordinator";
import { FreshRssTwoWaySync } from "../../../src/services/freshrss-two-way-sync";
import type { ArticleStateChange } from "../../../src/utils/article-update";

const endpoint = "https://reader.example.test/greader.php";
const scope = { endpoint, remoteUserId: "remote-user" };
const FEED_URL = "https://feed.example.test/rss.xml";
const READ = "user/-/state/com.google/read";
const STARRED = "user/-/state/com.google/starred";

const canonicalId = (id: string) =>
  `tag:google.com,2005:reader/item/${BigInt(id).toString(16).padStart(16, "0")}`;

class FakeFreshRss {
  readonly articles = new Map<string, { read: boolean; starred: boolean }>();
  readonly edits: string[] = [];
  /** Answers a matching request with an error instead. */
  failing: RegExp | null = null;
  /** Runs before a matching request is answered. */
  onRequest: ((url: string) => void | Promise<void>) | null = null;

  add(id: string, state: { read?: boolean; starred?: boolean } = {}) {
    this.articles.set(id, { read: false, starred: false, ...state });
  }

  readonly client: FreshRssHttpClient = {
    request: async ({ url, body }) => {
      await this.onRequest?.(url);
      if (this.failing?.test(url)) return { status: 503, text: "" };
      return { status: 200, text: this.answer(url, String(body ?? "")) };
    },
  };

  private answer(url: string, body: string): string {
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith("/accounts/ClientLogin")) return "Auth=session";
    if (pathname.endsWith("/user-info")) {
      return JSON.stringify({ userId: scope.remoteUserId });
    }
    if (pathname.endsWith("/token")) return "write-token";
    if (pathname.endsWith("/subscription/list")) {
      return JSON.stringify({
        subscriptions: [{ id: "feed/6", title: "Remote", url: FEED_URL }],
      });
    }
    if (pathname.endsWith("/stream/items/ids")) {
      const stream = searchParams.get("s") ?? "";
      const listed = [...this.articles]
        .filter(([, state]) => {
          if (stream.endsWith("/unread")) return !state.read;
          if (stream.endsWith("/starred")) return state.starred;
          return true;
        })
        .map(([id]) => ({ id }))
        .reverse();
      return JSON.stringify({ itemRefs: listed });
    }
    const ids = body
      .split("&")
      .filter((part) => part.startsWith("i="))
      .map((part) => decodeURIComponent(part.slice(2)));
    if (pathname.endsWith("/stream/items/contents")) {
      return JSON.stringify({
        items: ids.flatMap((id) => {
          const state = this.articles.get(id);
          return state
            ? [
                {
                  id: canonicalId(id),
                  title: `Article ${id}`,
                  alternate: [{ href: `https://article.example.test/${id}` }],
                  published: 1_800_000_000 + Number(id),
                  categories: [
                    ...(state.read ? [READ] : []),
                    ...(state.starred ? [STARRED] : []),
                  ],
                },
              ]
            : [];
        }),
      });
    }
    if (pathname.endsWith("/edit-tag")) {
      const form = new URLSearchParams(body);
      const tag = form.get("a") ?? form.get("r");
      for (const id of ids) {
        const state = this.articles.get(id);
        const field = tag === READ ? "read" : "starred";
        this.edits.push(`${form.has("a") ? "+" : "-"}${field} ${id}`);
        if (state) state[field] = form.has("a");
      }
      return "OK";
    }
    throw new Error(`Unexpected request: ${url}`);
  }
}

function memoryAdapter(files = new Map<string, string>()) {
  return {
    files,
    exists: async (path: string) => files.has(path),
    read: async (path: string) => files.get(path) ?? "",
    write: async (path: string, contents: string) => {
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
}

function makeOwner() {
  return {
    signal: new AbortController().signal,
    beginCommit: vi.fn(),
    throwIfInactive: () => undefined,
  };
}

/** The link file, which every device shares through Obsidian Sync. */
function makeSidecar(): FreshRssSidecarFile {
  return {
    version: 2,
    scope,
    pendingFacetMutations: [],
    feedBindings: [],
    articleBindings: [],
    checkpoints: [],
    continuations: [],
  };
}

class Device {
  readonly settings = structuredClone(DEFAULT_SETTINGS);
  readonly files = new Map<string, string>();
  readonly journaled: FreshRssStateChange[] = [];
  saveSettings = vi.fn(async () => undefined);
  twoWay!: FreshRssTwoWaySync;

  constructor(
    private readonly server: FakeFreshRss,
    private readonly sidecar: FreshRssSidecarFile,
    private readonly name = "a",
  ) {
    this.settings.storageMode = "vault-shards-v2";
    this.settings.metadataStorageMode = "vault-location";
    this.settings.metadataStorageFolder = "metadata";
    this.settings.metadataStorageSchemaVersion = 2;
    this.restart();
  }

  /** Drops what is in memory, as closing Obsidian does. */
  restart() {
    this.twoWay = new FreshRssTwoWaySync({
      getSettings: () => this.settings,
      saveSettings: () => this.saveSettings(),
      deviceState: new FreshRssDeviceState(
        memoryAdapter(this.files) as unknown as App["vault"]["adapter"],
        { folder: "device-local", deviceId: this.name },
      ),
      journalReceived: (changes) => this.journaled.push(...changes),
    });
  }

  item(id: string): FeedItem | undefined {
    return this.settings.feeds
      .flatMap((feed) => feed.items)
      .find((item) => item.guid === canonicalId(id));
  }

  /** What the user does in the dashboard: change the article, then record it. */
  async change(id: string, changes: ArticleStateChange["changes"]) {
    const item = this.item(id);
    if (item) Object.assign(item, changes);
    return this.twoWay.recordUserChanges([
      { feedUrl: FEED_URL, guid: canonicalId(id), changes },
    ]);
  }

  async refresh() {
    const statePort = this.twoWay.createPort(
      scope,
      new Set(this.sidecar.feedBindings.map(({ feedId }) => feedId)),
    );
    const outcome = await new FreshRssSyncCoordinator({
      httpClient: this.server.client,
      getSettings: () => this.settings,
      saveSettings: () => this.saveSettings(),
      verifyPersistedFeeds: async () => undefined,
      sidecarRepository: {
        read: async () => structuredClone(this.sidecar),
        write: async (next) => {
          Object.assign(this.sidecar, structuredClone(next));
        },
      },
      ...(statePort ? { statePort } : {}),
    }).run({
      endpoint,
      credentials: { username: "reader", apiPassword: "secret" },
      scope,
      owner: makeOwner(),
    });
    if (outcome.outcome !== "synced") throw new Error(outcome.outcome);
    return outcome.articleStates;
  }

  async compare(): Promise<FreshRssFirstExchangePlan> {
    const plan = await planFirstExchange({
      client: new FreshRssSyncClient(this.server.client, endpoint, "session"),
      feeds: this.settings.feeds,
      articleBindings: this.sidecar.articleBindings,
      unsent: await this.twoWay.listUnsent(scope),
      throwIfInactive: () => undefined,
    });
    if ("outcome" in plan) throw new Error(plan.outcome);
    return plan;
  }

  async turnOn() {
    await this.twoWay.enable(scope, await this.compare());
  }

  /** Obsidian Sync brings the other device's settings and article states. */
  receiveFrom(other: Device) {
    this.settings.feeds = structuredClone(other.settings.feeds);
    if (other.settings.freshRssTwoWay) {
      this.settings.freshRssTwoWay = { ...other.settings.freshRssTwoWay };
    } else {
      delete this.settings.freshRssTwoWay;
    }
  }
}

let server: FakeFreshRss;
let sidecar: FreshRssSidecarFile;
let device: Device;

beforeEach(() => {
  server = new FakeFreshRss();
  for (const id of ["1", "2", "3"]) server.add(id);
  sidecar = makeSidecar();
  device = new Device(server, sidecar);
});

async function startTwoWay() {
  await device.refresh();
  await device.turnOn();
  await device.refresh();
}

describe("with two-way sync off", () => {
  it("sends nothing, reads no states and imports articles as unread", async () => {
    const urls: string[] = [];
    server.onRequest = (url) => void urls.push(url);
    server.add("4", { read: true, starred: true });

    await device.refresh();
    await device.change("1", { read: true });
    expect(await device.refresh()).toBeUndefined();

    expect(device.item("4")).toMatchObject({ read: false });
    expect(device.item("4")?.starred).not.toBe(true);
    expect(server.edits).toEqual([]);
    expect(urls.some((url) => /token|edit-tag|state/.test(url))).toBe(false);
    expect(device.files.size).toBe(0);
  });
});

describe("turning it on", () => {
  it("counts what changes on each side and sends nothing yet", async () => {
    server.articles.get("2")!.read = true;
    server.articles.get("3")!.starred = true;
    await device.refresh();
    device.item("1")!.read = true;
    device.item("2")!.starred = true;

    const plan = await device.compare();

    expect(plan).toMatchObject({
      serverReadCount: 1,
      serverStarredCount: 1,
      localReadCount: 1,
      localStarredCount: 1,
    });
    expect(server.edits).toEqual([]);
    expect(device.settings.freshRssTwoWay).toBeUndefined();
  });

  it("makes an article read or starred on both sides when it is on one", async () => {
    server.articles.get("2")!.read = true;
    server.articles.get("3")!.starred = true;
    await device.refresh();
    device.item("1")!.read = true;
    device.item("2")!.starred = true;

    await device.turnOn();
    await device.refresh();

    for (const [id, state] of server.articles) {
      expect(device.item(id)?.read === true).toBe(state.read);
      expect(device.item(id)?.starred === true).toBe(state.starred);
    }
    expect(server.articles.get("1")).toEqual({ read: true, starred: false });
    expect(server.articles.get("2")).toEqual({ read: true, starred: true });
    expect(server.articles.get("3")).toEqual({ read: false, starred: true });
  });

  it("stays off when the setting cannot be saved", async () => {
    await device.refresh();
    device.item("1")!.read = true;
    device.saveSettings.mockRejectedValueOnce(new Error("disk full"));

    await expect(device.turnOn()).rejects.toThrow("disk full");

    expect(device.settings.freshRssTwoWay).toBeUndefined();
    expect(await device.twoWay.listUnsent(scope)).toEqual([]);
  });

  it("forgets unsent changes when it is turned off", async () => {
    await startTwoWay();
    await device.change("1", { read: true });

    await device.twoWay.disable();
    await device.refresh();

    expect(server.edits).toEqual([]);
    expect(device.item("1")?.read).toBe(true);
    expect(await device.twoWay.listUnsent(scope)).toEqual([]);
  });
});

describe("a refresh with two-way sync on", () => {
  beforeEach(startTwoWay);

  it("sends read, unread, star and unstar", async () => {
    await device.change("1", { read: true });
    await device.change("2", { starred: true });
    expect(await device.refresh()).toMatchObject({
      outcome: "exchanged",
      sentCount: 2,
      unsentCount: 0,
    });
    expect(server.articles.get("1")?.read).toBe(true);
    expect(server.articles.get("2")?.starred).toBe(true);

    await device.change("1", { read: false });
    await device.change("2", { starred: false });
    await device.refresh();
    expect(server.articles.get("1")?.read).toBe(false);
    expect(server.articles.get("2")?.starred).toBe(false);
    expect(device.item("1")?.read).toBe(false);
  });

  it("receives read, unread, star and unstar, and journals them", async () => {
    Object.assign(server.articles.get("1")!, { read: true, starred: true });
    expect(await device.refresh()).toMatchObject({ receivedCount: 2 });
    expect(device.item("1")).toMatchObject({ read: true, starred: true });
    expect(device.journaled).toHaveLength(2);

    Object.assign(server.articles.get("1")!, { read: false, starred: false });
    await device.refresh();
    expect(device.item("1")).toMatchObject({ read: false, starred: false });
    expect(server.edits).toEqual([]);
  });

  it("imports a new article with the server's marks", async () => {
    server.add("4", { read: true, starred: true });
    await device.refresh();
    expect(device.item("4")).toMatchObject({ read: true, starred: true });
  });

  it("sends only the last of several clicks on one article", async () => {
    await device.change("1", { read: true });
    await device.change("1", { read: false });
    await device.change("1", { read: true });
    await device.refresh();
    expect(server.edits).toEqual(["+read 1"]);
  });

  it("lets an unsent change win over a change on the server", async () => {
    await device.change("1", { starred: true });
    await device.refresh();
    server.articles.get("1")!.starred = false;
    await device.change("1", { starred: true });

    await device.refresh();

    expect(server.articles.get("1")?.starred).toBe(true);
    expect(device.item("1")?.starred).toBe(true);
  });

  it("keeps an unsent change through a failed send and a restart", async () => {
    await device.change("1", { read: true });
    server.failing = /edit-tag/;
    expect(await device.refresh()).toMatchObject({
      sentCount: 0,
      unsentCount: 1,
    });
    expect(device.item("1")?.read).toBe(true);

    device.restart();
    server.failing = null;
    await device.refresh();
    expect(server.articles.get("1")?.read).toBe(true);
  });

  it("changes nothing locally when a server list cannot be read whole", async () => {
    server.articles.get("1")!.read = true;
    await device.refresh();
    server.articles.get("2")!.read = true;
    server.failing = /starred/;

    expect(await device.refresh()).toMatchObject({ outcome: "unavailable" });
    expect(device.item("1")?.read).toBe(true);
    expect(device.item("2")?.read).toBe(false);

    server.failing = null;
    await device.refresh();
    expect(device.item("2")?.read).toBe(true);
  });

  it("sends a change after retention removed the article here", async () => {
    await device.change("1", { read: true });
    const feed = device.settings.feeds[0];
    feed.items = feed.items.filter((item) => item.guid !== canonicalId("1"));

    await device.refresh();

    expect(server.articles.get("1")?.read).toBe(true);
  });

  it("drops a change for an article the server no longer has, and says so", async () => {
    await device.change("1", { starred: true });
    server.articles.delete("1");

    expect(await device.refresh()).toMatchObject({
      goneCount: 1,
      sentCount: 0,
      unsentCount: 0,
    });
    expect(device.item("1")?.starred).toBe(true);
    expect(await device.refresh()).toMatchObject({ goneCount: 0 });
  });

  it("does not mark an article read here because the server deleted it", async () => {
    server.articles.delete("1");
    await device.refresh();
    expect(device.item("1")?.read).toBe(false);
  });

  it("keeps a click made while the refresh runs, and sends it next time", async () => {
    server.articles.get("2")!.read = true;
    server.onRequest = async (url) => {
      if (!url.includes("state%2Fcom.google%2Fstarred")) return;
      server.onRequest = null;
      await device.change("1", { read: true });
    };

    expect(await device.refresh()).toMatchObject({ unsentCount: 1 });
    expect(device.item("1")?.read).toBe(true);
    expect(device.item("2")?.read).toBe(true);
    expect(server.edits).toEqual([]);

    await device.refresh();
    expect(server.articles.get("1")?.read).toBe(true);
  });

  it("does not send what an auto-read rule marked", async () => {
    await device.change("1", { read: true, autoReadRuleIds: ["rule"] });
    await device.refresh();
    expect(server.edits).toEqual([]);
  });

  it("does not send a change whose own save failed", async () => {
    const undo = await device.change("1", { read: true });
    await undo();
    await device.refresh();
    expect(server.edits).toEqual([]);
  });

  it("never sends one account's changes to another, and keeps them", async () => {
    await device.change("1", { read: true });
    const other = { endpoint, remoteUserId: "somebody-else" };

    await device.twoWay.turnOffForOtherAccount(other);

    expect(device.settings.freshRssTwoWay).toBeUndefined();
    expect(device.twoWay.createPort(other, new Set())).toBeUndefined();
    expect(await device.twoWay.listUnsent(other)).toEqual([]);
    expect(await device.twoWay.listUnsent(scope)).toHaveLength(1);
  });
});

describe("an unsent change that a later change replaced", () => {
  beforeEach(startTwoWay);

  it("is dropped when the user changed the article while the setting was off", async () => {
    await device.change("1", { starred: true });
    const setting = device.settings.freshRssTwoWay;
    // Another device turned it off and on again, so this one kept its list.
    delete device.settings.freshRssTwoWay;
    await device.change("1", { starred: false });
    device.settings.freshRssTwoWay = setting;

    expect(await device.twoWay.listUnsent(scope)).toEqual([]);
    expect(await device.refresh()).toMatchObject({
      sentCount: 0,
      goneCount: 0,
      unsentCount: 0,
    });
    expect(server.edits).toEqual([]);
    expect(device.item("1")?.starred).toBe(false);
  });

  it("keeps the setting on when turning it off for another account cannot be saved", async () => {
    device.saveSettings.mockRejectedValueOnce(new Error("disk full"));
    await expect(
      device.twoWay.turnOffForOtherAccount({ endpoint, remoteUserId: "x" }),
    ).rejects.toThrow("disk full");
    expect(device.settings.freshRssTwoWay).toBeDefined();
  });
});

describe("two devices on Obsidian Sync", () => {
  let other: Device;

  beforeEach(async () => {
    await startTwoWay();
    other = new Device(server, sidecar, "b");
    other.receiveFrom(device);
    await other.refresh();
  });

  it("lets a later change from the other device win over an unsent one", async () => {
    await device.change("1", { starred: true });
    other.receiveFrom(device);
    await other.change("1", { starred: false });
    await other.refresh();
    device.receiveFrom(other);

    await device.refresh();

    expect(device.item("1")?.starred).toBe(false);
    expect(server.articles.get("1")?.starred).toBe(false);
    expect(server.edits).toEqual([]);
  });

  it("does not bring an expired change back over a synced one", async () => {
    await device.change("1", { read: true });
    sidecar.articleBindings = sidecar.articleBindings.filter(
      ({ guid }) => guid !== canonicalId("1"),
    );
    device.item("1")!.read = false;
    await device.refresh();
    expect(device.item("1")?.read).toBe(false);
  });

  it("keeps a star that the other device has not sent yet", async () => {
    await device.change("1", { starred: true });
    other.receiveFrom(device);

    await other.refresh();
    expect(other.item("1")?.starred).toBe(true);
    expect(server.edits).toEqual([]);

    await device.refresh();
    expect(server.articles.get("1")?.starred).toBe(true);
    await other.refresh();
    expect(other.item("1")?.starred).toBe(true);
    expect(server.edits).toEqual(["+starred 1"]);
  });

  it("ends the same everywhere after changes on both while apart", async () => {
    await device.change("1", { read: true });
    await other.change("2", { starred: true });
    server.articles.get("3")!.read = true;

    await device.refresh();
    await other.refresh();
    await device.refresh();

    for (const each of [device, other]) {
      expect(each.item("1")?.read).toBe(true);
      expect(each.item("2")?.starred).toBe(true);
      expect(each.item("3")?.read).toBe(true);
    }
    expect(server.edits).toEqual(["+read 1", "+starred 2"]);
    await other.refresh();
    expect(server.edits).toHaveLength(2);
  });
});
