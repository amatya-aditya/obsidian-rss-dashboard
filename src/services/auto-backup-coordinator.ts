/** What the coordinator needs of the full backup's scheduler. */
interface FullBackupRequests {
  request(): void;
  backupNow(): Promise<void>;
}

/**
 * Coordinates low-write automatic backup snapshots for one plugin session.
 *
 * The recovery baseline is taken once the session's settings have loaded, and
 * holds the state as loaded. Persisted changes after it only mark that
 * baseline stale until unload asks for one final best-effort snapshot.
 */
export class AutoBackupCoordinator {
  private persistedGeneration = 0;
  private hasSnapshot = false;
  private snapshotIsStale = false;
  private inFlightSnapshot: Promise<void> | null = null;
  private readonly writeSnapshot: () => Promise<void>;
  private readonly shouldWriteSnapshot: () => boolean;
  private readonly getTarget: () => string;
  private readonly fullBackup: FullBackupRequests | undefined;
  private snapshotTarget = "";
  private backupsWereEnabled = false;

  constructor(options: {
    writeSnapshot: () => Promise<void>;
    shouldWriteSnapshot?: () => boolean;
    /** Where the snapshot goes; the session needs a new one when it changes. */
    getTarget?: () => string;
    /** The daily full backup, which keeps its own schedule. */
    fullBackup?: FullBackupRequests;
  }) {
    this.writeSnapshot = options.writeSnapshot;
    this.shouldWriteSnapshot = options.shouldWriteSnapshot || (() => true);
    this.getTarget = options.getTarget ?? (() => "");
    this.fullBackup = options.fullBackup;
  }

  /**
   * Records a successful settings persistence. It establishes the recovery
   * baseline when the session has none; later persistence only marks it stale.
   */
  public async recordPersistedChange(): Promise<void> {
    this.persistedGeneration += 1;
    this.snapshotIsStale = true;
    this.fullBackup?.request();
    await this.ensureBaseline();
  }

  /**
   * Records that the session's settings loaded and nothing was persisted:
   * takes the recovery baseline of the loaded state when the session has none.
   * Unlike a persisted change it leaves the baseline current, since nothing
   * has changed since.
   */
  public async recordLoadedState(): Promise<void> {
    this.fullBackup?.request();
    await this.ensureBaseline();
  }

  private async ensureBaseline(): Promise<void> {
    if (!this.shouldWriteSnapshot()) {
      this.backupsWereEnabled = false;
      return;
    }

    if (!this.backupsWereEnabled) {
      this.hasSnapshot = false;
      this.backupsWereEnabled = true;
    }

    if (this.hasSnapshot && this.snapshotTarget === this.getTarget()) {
      return;
    }

    await this.writeSnapshotNow();
  }

  /**
   * Creates new backups before a storage migration, even when the session
   * already has a current recovery baseline and today has a full backup.
   */
  public async backupBeforeMigration(): Promise<void> {
    try {
      await this.snapshotBeforeMigration();
    } finally {
      await this.fullBackup?.backupNow();
    }
  }

  private async snapshotBeforeMigration(): Promise<void> {
    if (!this.shouldWriteSnapshot()) {
      this.backupsWereEnabled = false;
      return;
    }

    this.backupsWereEnabled = true;
    this.snapshotIsStale = true;
    if (this.inFlightSnapshot) {
      await this.inFlightSnapshot;
    }

    await this.writeSnapshotNow();
  }

  /**
   * Writes a final snapshot only when persistence since the last successful
   * snapshot made it stale. An in-flight snapshot is reused before deciding
   * whether a second write is necessary.
   */
  public async flushOnUnload(): Promise<void> {
    if (!this.shouldWriteSnapshot()) {
      this.backupsWereEnabled = false;
      return;
    }

    if (!this.backupsWereEnabled) {
      this.hasSnapshot = false;
      this.backupsWereEnabled = true;
    }

    if (this.inFlightSnapshot) {
      try {
        await this.inFlightSnapshot;
      } catch {
        // The failed snapshot remains stale and is retried below.
      }
    }

    if (this.snapshotIsStale) {
      await this.writeSnapshotNow();
    }
  }

  private async writeSnapshotNow(): Promise<void> {
    if (this.inFlightSnapshot) {
      await this.inFlightSnapshot;
      return;
    }

    const generationAtStart = this.persistedGeneration;
    const target = this.getTarget();
    const snapshot = this.writeSnapshot();
    this.inFlightSnapshot = snapshot;

    try {
      await snapshot;
      this.hasSnapshot = true;
      this.snapshotTarget = target;
      this.snapshotIsStale = generationAtStart !== this.persistedGeneration;
    } finally {
      this.inFlightSnapshot = null;
    }
  }
}
