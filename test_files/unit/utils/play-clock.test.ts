import { describe, expect, it } from "vitest";
import { PlayClock } from "../../../src/utils/play-clock";

function setUp() {
  const total = { seconds: 0, content: 0 };
  const clock = new PlayClock((seconds, content) => {
    total.seconds += seconds;
    total.content += content;
  });
  let now = 1_000_000;
  let position = 0;
  return {
    total,
    clock,
    seek: (to: number) => (position = to),
    wait: (seconds: number) => (now += seconds * 1000),
    /** Plays with a report each quarter of a second, as an audio element does. */
    play: (seconds: number, rate = 1, step = 0.25) => {
      clock.sample(position, rate, now);
      for (let played = 0; played < seconds; played += step) {
        now += step * 1000;
        position += step * rate;
        clock.sample(position, rate, now);
      }
    },
  };
}

describe("PlayClock", () => {
  it.each([0.5, 1, 2, 3])("adds ten minutes for ten minutes at %sx", (rate) => {
    const { total, clock, play } = setUp();
    play(600, rate);
    clock.stop();
    expect(total.seconds).toBeCloseTo(600);
    expect(total.content).toBeCloseTo(600 * rate);
  });

  it("adds nothing for a pause", () => {
    const { total, clock, play, wait } = setUp();
    play(12);
    clock.stop();
    wait(3600);
    play(12);
    clock.stop();
    expect(total.seconds).toBeCloseTo(24);
  });

  it("adds nothing for a seek in either direction", () => {
    const { total, clock, play, seek } = setUp();
    play(12);
    seek(900);
    play(12);
    seek(30);
    play(12);
    clock.stop();
    expect(total.seconds).toBeCloseTo(36);
  });

  it("adds nothing while the player waits for data or the computer sleeps", () => {
    const { total, clock, play, wait } = setUp();
    play(12);
    wait(3600);
    play(12);
    clock.stop();
    expect(total.seconds).toBeLessThanOrEqual(24.01);
    expect(total.seconds).toBeGreaterThan(19);
  });

  it("counts playing that was reported late, as with a locked phone", () => {
    const { total, clock, play } = setUp();
    play(600, 1, 60);
    clock.stop();
    expect(total.seconds).toBeCloseTo(600);
  });

  it("counts both parts when the speed changes", () => {
    const { total, clock, play } = setUp();
    play(12, 1);
    play(12, 2);
    clock.stop();
    expect(total.seconds).toBeCloseTo(24);
    expect(total.content).toBeCloseTo(36);
  });
});
