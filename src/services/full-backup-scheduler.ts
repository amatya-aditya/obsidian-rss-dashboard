/** Keeps the snapshot of every article out of the way of startup. */
export const FULL_BACKUP_DELAY_MS = 15_000;
/** A vault that cannot take the file should not try it after every save. */
export const FULL_BACKUP_RETRY_DELAY_MS = 60 * 60_000;

/**
 * Runs the full backup shortly after a load or a save. Whether one is due
 * today is the writer's decision, so a session that stays open for days still
 * gets a backup each day.
 */
export class FullBackupScheduler {
  private timer: number | null = null;
  private running: Promise<void> = Promise.resolve();
  private isDisposed = false;
  private hasFailed = false;

  constructor(
    private readonly options: {
      isEnabled: () => boolean;
      write: () => Promise<void>;
      /** Called for the first failure only, until a backup succeeds again. */
      onError: (error: unknown) => void;
    },
  ) {}

  /** Asks for a backup; later requests join the one already waiting. */
  public request(): void {
    if (this.isDisposed || this.timer !== null) return;
    if (!this.options.isEnabled()) return;
    this.timer = window.setTimeout(
      () => {
        this.timer = null;
        this.running = this.running.then(() => this.run());
      },
      this.hasFailed ? FULL_BACKUP_RETRY_DELAY_MS : FULL_BACKUP_DELAY_MS,
    );
  }

  /** Drops a waiting backup. Obsidian does not wait for a write on unload. */
  public dispose(): void {
    this.isDisposed = true;
    if (this.timer === null) return;
    window.clearTimeout(this.timer);
    this.timer = null;
  }

  private async run(): Promise<void> {
    if (this.isDisposed || !this.options.isEnabled()) return;
    try {
      await this.options.write();
      this.hasFailed = false;
    } catch (error) {
      if (!this.hasFailed) this.options.onError(error);
      this.hasFailed = true;
    }
  }
}
