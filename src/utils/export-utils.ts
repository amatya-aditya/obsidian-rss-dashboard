import type { App } from "obsidian";

/** `savedPath` is the vault path of an export that was saved in the vault. */
export type ExportBlobResult =
  "shared" | "downloaded" | "canceled" | "failed" | { savedPath: string };

/** Saves an export in the vault and resolves with its path. */
export type SaveExportToVault = (
  blob: Blob,
  filename: string,
) => Promise<string>;

/**
 * Saves an export under a free name in the user's attachment folder, which is
 * the vault root by default. An earlier export is never overwritten.
 */
export async function saveExportToVault(
  app: App,
  blob: Blob,
  filename: string,
): Promise<string> {
  const path = await app.fileManager.getAvailablePathForAttachment(
    filename,
    "",
  );
  await app.vault.create(path, await blob.text());
  return path;
}

export async function exportBlob(args: {
  blob: Blob;
  filename: string;
  isMobile: boolean;
  saveToVault?: SaveExportToVault;
}): Promise<ExportBlobResult> {
  const { blob, filename, isMobile, saveToVault } = args;

  if (isMobile) {
    const canShareFn = (navigator as unknown as { canShare?: unknown })
      .canShare;
    const shareFn = (navigator as unknown as { share?: unknown }).share;

    if (typeof shareFn === "function" && typeof File !== "undefined") {
      try {
        const file = new File([blob], filename, {
          type: blob.type || "application/octet-stream",
        });

        if (typeof canShareFn === "function") {
          // Called on `navigator`: a detached `canShare` throws.
          const sharer = navigator as unknown as {
            canShare: (data: unknown) => boolean;
          };
          if (!sharer.canShare({ files: [file] })) {
            throw new Error("navigator.canShare returned false");
          }
        }

        await (
          navigator as unknown as {
            share: (data: unknown) => Promise<void>;
          }
        ).share({
          files: [file],
          title: filename,
        });

        return "shared";
      } catch (error) {
        const errorName =
          error && typeof error === "object" && "name" in error
            ? String((error as { name?: unknown }).name)
            : "";

        if (errorName === "AbortError") {
          return "canceled";
        }
      }
    }

    // Android's web view cannot share files. Opening a `blob:` address there
    // replaces the whole app with a blank page (#2205).
    if (!saveToVault) return "failed";
    try {
      return { savedPath: await saveToVault(blob, filename) };
    } catch {
      return "failed";
    }
  }

  try {
    const url = URL.createObjectURL(blob);
    try {
      const doc = activeDocument;
      const a = doc.win.createEl("a");
      a.href = url;
      a.download = filename;
      doc.body.appendChild(a);
      a.click();
      a.remove();
      doc.win.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return "downloaded";
    } catch {
      URL.revokeObjectURL(url);
      return "failed";
    }
  } catch {
    return "failed";
  }
}

export type CopyToClipboardResult = "copied" | "failed";

/**
 * Copies text to the clipboard using the modern Clipboard API.
 * No fallback is provided for legacy browsers or insecure contexts.
 * @returns "copied" if successful, otherwise "failed".
 */
export async function copyTextToClipboard(
  text: string,
): Promise<CopyToClipboardResult> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return "copied";
    }
  } catch {
    // Clipboard API not available or failed
  }
  // No fallback for deprecated execCommand; fail gracefully
  return "failed";
}
