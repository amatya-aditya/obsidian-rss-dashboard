import { describe, expect, it } from "vitest";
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
});
