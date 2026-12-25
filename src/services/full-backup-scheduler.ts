/** Keeps the snapshot of every article out of the way of startup. */
export const FULL_BACKUP_DELAY_MS = 15_000;

/**
 * Runs the full backup shortly after a load or a save. Whether one is due
 * today is the writer's decision, so a session that stays open for days still
 * gets a backup each day.
 */
export class FullBackupScheduler {
  private timer: number | null = null;
  private inFlight: Promise<void> | null = null;
  private isDisposed = false;
  private hasReportedFailure = false;

  constructor(
    private readonly options: {
      isEnabled: () => boolean;
      write: (options: { force: boolean }) => Promise<void>;
      /** Called for the first failure only, until a backup succeeds again. */
      onError: (error: unknown) => void;
    },
  ) {}

  /** Asks for a backup; later requests join the one already waiting. */
  public request(): void {
    if (this.isDisposed || this.timer !== null || this.inFlight) return;
    if (!this.options.isEnabled()) return;
    this.timer = window.setTimeout(() => {
      this.timer = null;
      void this.run(false).catch((error: unknown) => {
        if (this.hasReportedFailure) return;
        this.hasReportedFailure = true;
        this.options.onError(error);
      });
    }, FULL_BACKUP_DELAY_MS);
  }

  /** Writes a backup now, even when today already has one. */
  public async backupNow(): Promise<void> {
    this.clearTimer();
    try {
      await this.inFlight;
    } catch {
      // Reported by the run that failed; this one writes a new copy.
    }
    await this.run(true);
  }

  /** Drops a waiting backup. Obsidian does not wait for a write on unload. */
  public dispose(): void {
    this.isDisposed = true;
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    window.clearTimeout(this.timer);
    this.timer = null;
  }

  private async run(force: boolean): Promise<void> {
    if (this.isDisposed || !this.options.isEnabled()) return;
    const write = this.options.write({ force });
    this.inFlight = write;
    try {
      await write;
      this.hasReportedFailure = false;
    } finally {
      this.inFlight = null;
    }
  }
}
