import { describe, expect, it } from "vitest";
import {
  addToQueue,
  AUTO_QUEUE_LIMIT,
  autoAddToQueue,
  hasNewerQueue,
  mergePlaybackQueues,
  QUEUE_REMOVAL_LIFETIME_MS,
  queuedGuids,
  queueEntries,
  removeFromQueue,
  reorderQueue,
  replaceQueue,
  restoreQueue,
} from "../../../src/services/playback-queue";
import {
  applyFeedRetentionLimits,
  retentionProtectionsOf,
} from "../../../src/services/feed-parser/feed-retention";
import {
  DEFAULT_SETTINGS,
  type Feed,
  type PlaybackQueue,
} from "../../../src/types/types";

const ref = (guid: string) => ({ feedId: "feed", guid });
const refs = (...guids: string[]) => guids.map(ref);
const order = (queue: unknown) => queueEntries(queue).map(({ guid }) => guid);

function queueOf(...guids: string[]): PlaybackQueue | undefined {
  return addToQueue(undefined, refs(...guids), "end", 1000);
}

/** Joins both ways round and expects the same queue. */
function join(left: unknown, right: unknown, now = 9000): string[] {
  const merged = mergePlaybackQueues(left, right, now);
  expect(mergePlaybackQueues(right, left, now)).toEqual(merged);
  expect(mergePlaybackQueues(merged, left, now)).toEqual(merged);
  return order(merged);
}

describe("changing the queue", () => {
  it("adds to the end and to the top", () => {
    const queue = addToQueue(queueOf("a", "b"), refs("c"), "end", 2000);
    expect(order(addToQueue(queue, refs("d", "e"), "next", 3000))).toEqual([
      "d",
      "e",
      "a",
      "b",
      "c",
    ]);
  });

  it("moves an item that is already queued instead of adding it twice", () => {
    expect(
      order(addToQueue(queueOf("a", "b"), refs("b"), "next", 2000)),
    ).toEqual(["b", "a"]);
  });

  it("keeps items a new order leaves out, at the end", () => {
    expect(
      order(reorderQueue(queueOf("a", "b", "c"), refs("c"), 2000)),
    ).toEqual(["c", "a", "b"]);
  });

  it("adds an item again after it was removed at the same moment", () => {
    const removed = removeFromQueue(queueOf("a"), refs("a"), 1000);
    expect(order(removed)).toEqual([]);
    expect(order(addToQueue(removed, refs("a"), "end", 1000))).toEqual(["a"]);
  });

  it("undoes a removal in place and keeps what was added since", () => {
    const before = queueOf("a", "b", "c");
    const removed = removeFromQueue(before, refs("b"), 2000);
    const later = addToQueue(removed, refs("d"), "end", 3000);
    expect(order(restoreQueue(later, queueEntries(before), 4000))).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });

  it("takes exactly the queue of an imported backup", () => {
    const queue = replaceQueue(queueOf("a", "b"), queueOf("c", "a"), 2000);
    expect(order(queue)).toEqual(["c", "a"]);
    // Another device's old copy must not bring the replaced item back.
    expect(join(queue, queueOf("a", "b"))).toEqual(["c", "a"]);
  });
});

describe("joining two devices' queues", () => {
  it("keeps what each side added", () => {
    const base = queueOf("a", "b");
    expect(
      join(
        addToQueue(base, refs("x"), "next", 2000),
        addToQueue(base, refs("y"), "end", 3000),
      ),
    ).toEqual(["x", "a", "b", "y"]);
  });

  it("keeps a removal against an unchanged copy, and an addition beside it", () => {
    const base = queueOf("a", "b");
    expect(
      join(
        removeFromQueue(base, refs("a"), 2000),
        addToQueue(base, refs("c"), "end", 1500),
      ),
    ).toEqual(["b", "c"]);
  });

  it("lets the later of a removal and a new addition stand", () => {
    const removed = removeFromQueue(queueOf("a"), refs("a"), 2000);
    const added = addToQueue(removed, refs("a"), "end", 3000);
    expect(join(removed, added)).toEqual(["a"]);
    expect(join(removeFromQueue(added, refs("a"), 4000), added)).toEqual([]);
  });

  it("takes the later order, also over a later addition", () => {
    const base = queueOf("a", "b", "c");
    const first = reorderQueue(base, refs("b", "a", "c"), 2000);
    const second = reorderQueue(base, refs("c", "b", "a"), 3000);
    expect(join(first, second)).toEqual(["c", "b", "a"]);
    expect(join(second, addToQueue(base, refs("d"), "end", 4000))).toEqual([
      "c",
      "d",
      "b",
      "a",
    ]);
  });

  it("reaches one queue when both sides added at once", () => {
    const base = queueOf("a");
    expect(
      join(
        addToQueue(base, refs("x"), "end", 2000),
        addToQueue(base, refs("y"), "end", 2000),
      ),
    ).toHaveLength(3);
  });

  it("survives damaged data", () => {
    expect(mergePlaybackQueues("x", null)).toBeUndefined();
    expect(
      join(queueOf("a"), {
        entries: [1, { guid: "b" }],
        added: [],
        removed: 4,
      }),
    ).toEqual(["a"]);
  });

  it("forgets a removal after its lifetime", () => {
    const removed = removeFromQueue(queueOf("a"), refs("a"), 2000);
    expect(
      mergePlaybackQueues(removed, undefined, 2001 + QUEUE_REMOVAL_LIFETIME_MS),
    ).toBeUndefined();
  });

  it("knows whether a copy has something the other lacks", () => {
    const base = queueOf("a", "b");
    const removed = removeFromQueue(base, refs("a"), 2000);
    expect(hasNewerQueue(removed, base, 3000)).toBe(true);
    expect(hasNewerQueue(base, removed, 3000)).toBe(false);
    expect(hasNewerQueue(base, base, 3000)).toBe(false);
    expect(hasNewerQueue(undefined, base, 3000)).toBe(false);
    expect(
      hasNewerQueue(reorderQueue(base, refs("b", "a"), 2000), base, 3000),
    ).toBe(true);
  });
});

describe("cleanup", () => {
  it("keeps a queued article past the age and count limits", () => {
    const item = (guid: string, pubDate: string) => ({ guid, pubDate });
    const feed = {
      autoDeleteDuration: 1,
      maxItemsLimit: 1,
      items: [
        item("new", "2026-01-10T00:00:00Z"),
        item("newer", "2026-01-10T01:00:00Z"),
        item("old", "2020-01-01T00:00:00Z"),
        item("old-queued", "2020-01-01T00:00:00Z"),
      ],
    } as unknown as Feed;
    const kept = applyFeedRetentionLimits(feed, {
      nowMs: Date.parse("2026-01-10T02:00:00Z"),
      protections: retentionProtectionsOf({
        ...DEFAULT_SETTINGS,
        playbackQueue: queueOf("old-queued"),
      }),
    });
    expect(kept.items.map(({ guid }) => guid)).toEqual(["newer", "old-queued"]);
  });

  describe("automatic adding", () => {
    const found = (
      guid: string,
      publishedAt: number,
      position: "next" | "end" = "end",
    ) => ({ ...ref(guid), publishedAt, position });

    it("puts the oldest first at the top and at the end", () => {
      const { queue, addedCount } = autoAddToQueue(
        queueOf("a", "b"),
        [
          found("end2", 20),
          found("top2", 21, "next"),
          found("end1", 10),
          found("top1", 11, "next"),
        ],
        2000,
      );
      expect(order(queue)).toEqual(["top1", "top2", "a", "b", "end1", "end2"]);
      expect(addedCount).toBe(4);
    });

    it("leaves queued and removed items as they are", () => {
      const queue = removeFromQueue(queueOf("a", "b"), refs("a"), 1500);
      const again = autoAddToQueue(
        queue,
        [found("a", 1600), found("b", 1600, "next")],
        2000,
      );
      expect(again.addedCount).toBe(0);
      expect(again.queue).toEqual(queue);
    });

    it("stops at the limit, which adding by hand can pass", () => {
      const guids = Array.from({ length: AUTO_QUEUE_LIMIT - 1 }, (_, i) =>
        String(i),
      );
      const { queue, addedCount } = autoAddToQueue(
        queueOf(...guids),
        [found("later", 20), found("first", 10)],
        2000,
      );
      expect(addedCount).toBe(1);
      expect(order(queue).at(-1)).toBe("first");
      expect(order(addToQueue(queue, refs("hand"), "end", 2100))).toHaveLength(
        AUTO_QUEUE_LIMIT + 1,
      );
    });

    it("joins one episode that two devices found into one item", () => {
      const left = autoAddToQueue(undefined, [found("a", 10)], 2000).queue;
      const right = autoAddToQueue(undefined, [found("a", 10)], 3000).queue;
      expect(order(mergePlaybackQueues(left, right, 4000))).toEqual(["a"]);
    });

    it("does not bring back an item when an offline device finds it later", () => {
      const added = autoAddToQueue(undefined, [found("a", 10)], 2000).queue;
      const removed = removeFromQueue(added, refs("a"), 3000);
      const offline = autoAddToQueue(undefined, [found("a", 10)], 9000).queue;
      expect(order(offline)).toEqual(["a"]);
      expect(order(mergePlaybackQueues(removed, offline, 9500))).toEqual([]);
      expect(order(mergePlaybackQueues(offline, removed, 9500))).toEqual([]);
    });
  });

  it("reads the guids again after the queue changed", () => {
    const queue = queueOf("a");
    expect([...queuedGuids(queue)]).toEqual(["a"]);
    expect([...queuedGuids(addToQueue(queue, refs("b"), "end"))]).toEqual([
      "a",
      "b",
    ]);
  });
});
