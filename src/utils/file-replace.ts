import type { App } from "obsidian";

const TEMP_WRITE_ATTEMPTS = 3;

/**
 * Writes `content` to a temporary file and reads it back before anything
 * replaces the real file with it. On Obsidian 1.15.1 for Android a lone
 * `adapter.write` sometimes resolves with a 0-byte file on disk, and the
 * replacement then destroyed the good copy (#2091). A bad write is repeated;
 * if none lands whole this throws, and the caller keeps the old file.
 */
export async function writeVerifiedTemp(
  adapter: App["vault"]["adapter"],
  tempPath: string,
  content: string,
): Promise<void> {
  for (let attempt = 0; attempt < TEMP_WRITE_ATTEMPTS; attempt += 1) {
    await adapter.write(tempPath, content);
    if ((await adapter.read(tempPath)) === content) return;
  }
  throw new Error(`Incomplete write to ${tempPath}; kept the existing file.`);
}

/** Another program, such as Obsidian Sync, wrote the file during its replacement. */
export class FileArrivedDuringReplaceError extends Error {}

/**
 * Moves a completed sibling temporary file onto its destination path.
 *
 * On Obsidian 1.14.4 desktop (Windows) `adapter.rename` refuses a destination
 * that already exists with "Destination file already exists!", unlike Node's
 * `fs.rename`. Every snapshot and journal rewrite replaces an existing file, so
 * remove the destination first and then rename the complete temporary file into
 * place. The temporary file stays whole until the rename, so a failure leaves
 * the new content recoverable next to the old path (#1380).
 *
 * Throws `FileArrivedDuringReplaceError` if a file landed on the path between
 * the two steps, so that the caller can take it in first (#2286).
 */
export async function replaceFileWithTemp(
  adapter: App["vault"]["adapter"],
  tempPath: string,
  path: string,
): Promise<void> {
  if (await adapter.exists(path)) {
    await adapter.remove(path);
  }
  try {
    await adapter.rename(tempPath, path);
  } catch (error) {
    if (!(await adapter.exists(path))) throw error;
    throw new FileArrivedDuringReplaceError(
      error instanceof Error ? error.message : String(error),
    );
  }
}
