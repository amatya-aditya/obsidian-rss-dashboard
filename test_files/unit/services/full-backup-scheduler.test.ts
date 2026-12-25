import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FULL_BACKUP_DELAY_MS,
  FULL_BACKUP_RETRY_DELAY_MS,
  FullBackupScheduler,
} from "../../../src/services/full-backup-scheduler";

describe("FullBackupScheduler", () => {
  let isEnabled: boolean;
  const write = vi.fn<() => Promise<void>>();
  const onError = vi.fn<(error: unknown) => void>();
  let scheduler: FullBackupScheduler;

  beforeEach(() => {
    vi.useFakeTimers();
    isEnabled = true;
    write.mockReset().mockResolvedValue(undefined);
    onError.mockReset();
    scheduler = new FullBackupScheduler({
      isEnabled: () => isEnabled,
      write,
      onError,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("writes once for a burst of requests, and only after the delay", async () => {
    scheduler.request();
    scheduler.request();
    await vi.advanceTimersByTimeAsync(FULL_BACKUP_DELAY_MS - 1);
    expect(write).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(write).toHaveBeenCalledOnce();
  });

  it("asks again on a later request, so a long session gets its daily backup", async () => {
    scheduler.request();
    await vi.advanceTimersByTimeAsync(FULL_BACKUP_DELAY_MS);
    scheduler.request();
    await vi.advanceTimersByTimeAsync(FULL_BACKUP_DELAY_MS);

    expect(write).toHaveBeenCalledTimes(2);
  });

  it("writes nothing when backups are off, or turned off while one waits", async () => {
    isEnabled = false;
    scheduler.request();
    expect(vi.getTimerCount()).toBe(0);

    isEnabled = true;
    scheduler.request();
    isEnabled = false;
    await vi.advanceTimersByTimeAsync(FULL_BACKUP_DELAY_MS);
    expect(write).not.toHaveBeenCalled();
  });

  it("reports a failure once and waits longer before the next try", async () => {
    const failure = new Error("disk full");
    write.mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
    scheduler.request();
    await vi.advanceTimersByTimeAsync(FULL_BACKUP_DELAY_MS);
    expect(onError).toHaveBeenCalledExactlyOnceWith(failure);

    scheduler.request();
    await vi.advanceTimersByTimeAsync(FULL_BACKUP_RETRY_DELAY_MS - 1);
    expect(write).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(write).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledOnce();
  });

  it("keeps a request made during a backup, and runs it after that one", async () => {
    let finishFirst = (): void => {};
    write.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishFirst = resolve)),
    );
    scheduler.request();
    await vi.advanceTimersByTimeAsync(FULL_BACKUP_DELAY_MS);
    scheduler.request();
    await vi.advanceTimersByTimeAsync(FULL_BACKUP_DELAY_MS);
    expect(write).toHaveBeenCalledTimes(1);

    finishFirst();
    await vi.advanceTimersByTimeAsync(0);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("drops a waiting backup on unload and takes no new request", () => {
    scheduler.request();
    scheduler.dispose();
    scheduler.request();
    expect(vi.getTimerCount()).toBe(0);
  });
});
