/**
 * Obsidian Sync skips a file above the plan's size limit and logs that only in
 * its own activity log (#2230). Plugins cannot read the plan, so the smallest
 * limit, 5 MB on Sync Standard, decides when to warn.
 */
export const SYNC_STANDARD_MAX_FILE_BYTES = 5 * 1024 * 1024;

const UTF8_MAX_BYTES_PER_UNIT = 3;

export interface LargeFeedFile {
  title: string;
  bytes: number;
}

/** The UTF-8 size of the text when it is over the limit, otherwise null. */
export function sizeOverSyncLimit(text: string): number | null {
  // Most feed files are far below the limit and need no encoding.
  if (text.length * UTF8_MAX_BYTES_PER_UNIT <= SYNC_STANDARD_MAX_FILE_BYTES) {
    return null;
  }
  const bytes = new TextEncoder().encode(text).length;
  return bytes > SYNC_STANDARD_MAX_FILE_BYTES ? bytes : null;
}

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const LIMIT_EXPLANATION =
  "Obsidian Sync Standard does not sync files over 5 MB";
const REDUCE_HINT =
  "lower Max items limit in Edit feed > Feed options. This removes the oldest articles";

export function largeFeedFileWarning(bytes: number): string {
  return `This feed's file is ${formatMegabytes(bytes)}. ${LIMIT_EXPLANATION}, so changes to this feed may not reach your other devices. To make the file smaller, ${REDUCE_HINT}.`;
}

export function largeFeedFilesNotice(files: readonly LargeFeedFile[]): string {
  const names = files
    .map(({ title, bytes }) => `"${title}" (${formatMegabytes(bytes)})`)
    .join(", ");
  return files.length === 1
    ? `RSS Dashboard: The file of the feed ${names} is too large for some sync plans. ${LIMIT_EXPLANATION}, so changes to this feed may not reach your other devices. To make the file smaller, ${REDUCE_HINT}.`
    : `RSS Dashboard: The files of these feeds are too large for some sync plans: ${names}. ${LIMIT_EXPLANATION}, so changes to these feeds may not reach your other devices. To make a file smaller, ${REDUCE_HINT}.`;
}

export function largeUserStateNotice(bytes: number): string {
  const size = formatMegabytes(bytes);
  return `RSS Dashboard: The file with your article marks, user-state.json, is ${size}. Obsidian Sync Standard does not sync files over 5 MB, so your read, starred, saved and tag marks may not reach your other devices. To make the file smaller, remove feeds that you no longer need.`;
}
