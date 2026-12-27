/** How much playing is put together before it is reported. */
const REPORT_AFTER_SECONDS = 5;

/** How far a position may run ahead of the clock before it counts as a seek. */
const SEEK_TOLERANCE_SECONDS = 2;
const BACK_TOLERANCE_SECONDS = 0.5;

interface Sample {
  position: number;
  at: number;
}

/**
 * Turns the positions a player reports into real playing time (#2296). It
 * counts what both the clock and the position moved, so a pause, a stall, a
 * sleeping computer and a skipped part add nothing, whatever the speed.
 */
export class PlayClock {
  private from: Sample | null = null;
  private last: Sample | null = null;
  private rate = 1;

  /** `content` is how much of the audio or video played in those seconds. */
  constructor(
    private readonly onPlayed: (seconds: number, content: number) => void,
  ) {}

  /** Reports the position of a player that is playing. */
  sample(position: number, rate: number, now = Date.now()): void {
    if (!Number.isFinite(position) || !(rate > 0)) return;
    const sample = { position, at: now };
    if (!this.from || !this.last || rate !== this.rate) {
      this.commit();
      this.rate = rate;
      this.from = this.last = sample;
      return;
    }
    const moved = (position - this.last.position) / rate;
    const elapsed = (now - this.last.at) / 1000;
    if (
      moved < -BACK_TOLERANCE_SECONDS ||
      moved > elapsed + SEEK_TOLERANCE_SECONDS
    ) {
      this.commit();
      this.from = this.last = sample;
      return;
    }
    this.last = sample;
    if (now - this.from.at < REPORT_AFTER_SECONDS * 1000) return;
    this.commit();
    this.from = sample;
  }

  /** The player paused, ended or took another item. */
  stop(): void {
    this.commit();
    this.from = this.last = null;
  }

  private commit(): void {
    const { from, last, rate } = this;
    if (!from || !last) return;
    const seconds = Math.min(
      (last.at - from.at) / 1000,
      (last.position - from.position) / rate,
    );
    if (seconds > 0) this.onPlayed(seconds, seconds * rate);
  }
}
