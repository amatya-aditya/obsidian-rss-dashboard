/**
 * Obsidian Sync skips a file above the plan's size limit and logs that only in
 * its own activity log (#2230). Plugins cannot read the plan, so the smallest
 * limit, 5 MB on Sync Standard, decides when to warn.
 */
const SYNC_STANDARD_MAX_FILE_BYTES = 5 * 1024 * 1024;

const UTF8_MAX_BYTES_PER_UNIT = 3;

/** The UTF-8 size of the text when it is over the limit, otherwise null. */
export function sizeOverSyncLimit(text: string): number | null {
  // Most files are far below the limit and need no encoding.
  if (text.length * UTF8_MAX_BYTES_PER_UNIT <= SYNC_STANDARD_MAX_FILE_BYTES) {
    return null;
  }
  const bytes = new TextEncoder().encode(text).length;
  return bytes > SYNC_STANDARD_MAX_FILE_BYTES ? bytes : null;
}

export function largeUserStateNotice(bytes: number): string {
  const size = `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `RSS Dashboard: The file with your article marks, user-state.json, is ${size}. Obsidian Sync Standard does not sync files over 5 MB, so your read, starred, saved and tag marks may not reach your other devices. To make the file smaller, remove feeds that you no longer need.`;
}
