import { describe, expect, it, vi } from "vitest";
import { NowPlayingPlayers } from "../../../src/services/now-playing";
import { queueItem } from "./playback-queue-fixtures";

const FEED = "https://show.example/feed";
const a = queueItem({ guid: "a", feedUrl: FEED });
const b = queueItem({ guid: "b", feedUrl: FEED });

describe("NowPlayingPlayers", () => {
  it("prefers the player that plays, then the one used last", () => {
    const players = new NowPlayingPlayers();
    const [one, two] = [{}, {}];
    const shown = () => players.current()?.item.guid;
    expect(shown()).toBeUndefined();

    players.open(one, a);
    players.open(two, b);
    expect(shown()).toBe("b");
    players.played(one, 5);
    players.open(two, b);
    expect(shown()).toBe("a");
    players.paused(one);
    expect(shown()).toBe("b");
    players.close(two);
    expect(shown()).toBe("a");
  });

  it("keeps the position when a player draws the same item again", () => {
    const players = new NowPlayingPlayers();
    const player = {};
    players.open(player, a);
    players.played(player, 90);
    players.open(player, a);
    expect(players.positionOf(player)).toBe(90);
    players.open(player, b);
    expect(players.positionOf(player)).toBeNull();
  });

  it("pauses the player that plays when another one starts", () => {
    const players = new NowPlayingPlayers();
    const [one, two, idle] = [{}, {}, {}];
    const [toggleOne, toggleTwo, toggleIdle] = [vi.fn(), vi.fn(), vi.fn()];
    players.open(one, a, toggleOne);
    players.open(two, b, toggleTwo);
    players.open(idle, b, toggleIdle);
    players.played(one, 1);
    players.played(two, 1);
    // The first player reports its pause a moment later.
    players.played(one, 2);
    players.played(two, 2);
    players.paused(one);

    expect(toggleOne).toHaveBeenCalledOnce();
    expect(toggleTwo).not.toHaveBeenCalled();
    expect(toggleIdle).not.toHaveBeenCalled();
    expect(players.current()?.item).toBe(b);
  });
});
