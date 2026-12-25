import { describe, expect, it } from "vitest";
import {
  FEED_REMOVAL_LIFETIME_MS,
  hasNewerFeedRemovals,
  removedFeedIds,
  mergeFeedRemovals,
  stampFeedRemovals,
} from "../../../src/services/feed-removals";

const NOW = 1_800_000_000_000;

describe("the shared record of deleted feeds", () => {
  it("records a feed that is no longer listed", () => {
    const removals = stampFeedRemovals(["a", "b"], ["b"], undefined, NOW);

    expect(removals).toEqual({ deleted: { a: NOW }, restored: {} });
    expect(removedFeedIds(removals).has("a")).toBe(true);
    expect(removedFeedIds(removals).has("b")).toBe(false);
  });

  it("stays absent while nothing was deleted", () => {
    expect(stampFeedRemovals(["a"], ["a", "b"], undefined, NOW)).toBe(
      undefined,
    );
    expect(mergeFeedRemovals(undefined, undefined, NOW)).toBe(undefined);
  });

  it("does not move the time of a delete that is already recorded", () => {
    const first = stampFeedRemovals(["a"], [], undefined, NOW);

    expect(stampFeedRemovals(["a"], [], first, NOW + 5)).toEqual(first);
  });

  it("orders a restore after the delete, also when this clock is behind", () => {
    const deleted = stampFeedRemovals(["a"], [], undefined, NOW);
    const restored = stampFeedRemovals([], ["a"], deleted, NOW - 60_000);
    const again = stampFeedRemovals(["a"], [], restored, NOW - 50_000);

    expect(removedFeedIds(restored).has("a")).toBe(false);
    expect(
      removedFeedIds(mergeFeedRemovals(deleted, restored, NOW)).has("a"),
    ).toBe(false);
    expect(
      removedFeedIds(mergeFeedRemovals(restored, again, NOW)).has("a"),
    ).toBe(true);
  });

  it("merges to the same record in either order", () => {
    const left = { deleted: { a: NOW, b: NOW - 5 }, restored: { b: NOW } };
    const right = { deleted: { b: NOW + 5 }, restored: { a: NOW - 5 } };

    expect(mergeFeedRemovals(left, right, NOW)).toEqual(
      mergeFeedRemovals(right, left, NOW),
    );
  });

  it("drops an entry after its lifetime, without asking for a save", () => {
    const old = {
      deleted: { a: NOW - FEED_REMOVAL_LIFETIME_MS - 1, b: NOW },
      restored: {},
    };
    const merged = mergeFeedRemovals(old, undefined, NOW);

    expect(merged).toEqual({ deleted: { b: NOW }, restored: {} });
    expect(hasNewerFeedRemovals(merged, old)).toBe(false);
    expect(hasNewerFeedRemovals(old, merged)).toBe(true);
  });

  it("ignores a damaged record", () => {
    expect(mergeFeedRemovals("x", { deleted: ["a"], restored: 3 }, NOW)).toBe(
      undefined,
    );
    expect(
      mergeFeedRemovals(
        { deleted: { a: "soon", b: NaN, c: NOW } },
        undefined,
        NOW,
      ),
    ).toEqual({ deleted: { c: NOW }, restored: {} });
  });
});
