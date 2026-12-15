import type { App } from "obsidian";

export interface PodcastDownloadProgress {
  bytesWritten: number;
  totalBytes: number | null;
  canceling?: boolean;
  saving?: boolean;
}

interface TransferOptions {
  signal: AbortSignal;
  onProgress: (progress: PodcastDownloadProgress) => void;
  onCommit: () => void;
}

export class PodcastDownloadTransferError extends Error {
  constructor(
    message: string,
    readonly noticeMessage: string,
  ) {
    super(message);
    this.name = "PodcastDownloadTransferError";
  }
}

export class PodcastDownloadCleanupError extends Error {
  constructor(
    readonly filePath: string,
    readonly cause: unknown,
  ) {
    super(`Could not remove partial podcast download: ${filePath}`);
    this.name = "PodcastDownloadCleanupError";
  }
}

function partialPathFor(targetPath: string): string {
  const slash = targetPath.lastIndexOf("/");
  const folder = targetPath.slice(0, slash + 1);
  const name = targetPath.slice(slash + 1);
  const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `${folder}.${token}.${name}.podcast-partial`;
}

function responseLength(response: Response): number | null {
  // Fetch can transparently decode a response body while leaving the wire
  // Content-Length visible. Skip comparison when that non-identity encoding
  // is exposed; otherwise honor the declared total as the response contract.
  const encoding = response.headers.get("content-encoding");
  if (encoding && encoding.toLowerCase() !== "identity") return null;
  const value = response.headers.get("content-length");
  if (value === null || !/^\d+$/.test(value.trim())) return null;
  const length = Number(value);
  return Number.isSafeInteger(length) ? length : null;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer;
  }
  const data = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(data).set(bytes);
  return data;
}

function streamingUnavailableError(): PodcastDownloadTransferError {
  return new PodcastDownloadTransferError(
    "The source did not provide a readable response stream.",
    "This source cannot be downloaded as a stream. Check its audio URL or try another source.",
  );
}

async function writeResponseStream(
  adapter: App["vault"]["adapter"],
  partialPath: string,
  response: Response,
  signal: AbortSignal,
  onProgress: TransferOptions["onProgress"],
): Promise<void> {
  if (!response.body) throw streamingUnavailableError();
  const totalBytes = responseLength(response);
  let bytesWritten = 0;
  let wroteChunk = false;
  onProgress({ bytesWritten, totalBytes });

  const reader = response.body.getReader();
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      const nextBytesWritten = bytesWritten + value.byteLength;
      if (totalBytes !== null && nextBytesWritten > totalBytes) {
        throw new PodcastDownloadTransferError(
          `Podcast response exceeded its declared length of ${totalBytes} bytes.`,
          "The podcast host sent an unexpected amount of audio. Check the audio URL or try another source.",
        );
      }

      const chunk = toArrayBuffer(value);
      if (wroteChunk) await adapter.appendBinary(partialPath, chunk);
      else {
        await adapter.writeBinary(partialPath, chunk);
        wroteChunk = true;
      }
      bytesWritten = nextBytesWritten;
      onProgress({ bytesWritten, totalBytes });
    }
  } catch (error) {
    try {
      await reader.cancel();
    } catch {
      // The response stream may already have been canceled or errored.
    }
    if (signal.aborted) throw error;
    if (error instanceof PodcastDownloadTransferError) throw error;
    throw new PodcastDownloadTransferError(
      "Reading the podcast response stream failed.",
      "The download was interrupted. Check your connection and try again.",
    );
  } finally {
    reader.releaseLock();
  }

  if (bytesWritten === 0) {
    throw new PodcastDownloadTransferError(
      "Podcast server returned an empty audio file.",
      "The podcast host returned an empty audio file. Check the audio URL or try another source.",
    );
  }
  if (totalBytes !== null && bytesWritten !== totalBytes) {
    throw new PodcastDownloadTransferError(
      `Incomplete podcast download: received ${bytesWritten} of ${totalBytes} bytes.`,
      "The podcast host sent an incomplete audio file. Check the audio URL or try again.",
    );
  }
}

export async function downloadPodcastAudio(
  vault: App["vault"],
  url: string,
  targetPath: string,
  { signal, onProgress, onCommit }: TransferOptions,
): Promise<void> {
  const adapter = vault.adapter;
  const partialPath = partialPathFor(targetPath);
  let moved = false;

  try {
    signal.throwIfAborted();
    let response: Response;
    try {
      response = await window.fetch(url, {
        method: "GET",
        signal,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof TypeError) {
        throw new PodcastDownloadTransferError(
          "The source could not be opened as a readable stream.",
          "Could not start a streamed download. Check your connection or audio URL, or try another source.",
        );
      }
      throw new PodcastDownloadTransferError(
        "The podcast response could not be opened.",
        "Could not start the download. Check your connection and try again.",
      );
    }

    if (!response.ok) {
      await response.body?.cancel();
      throw new PodcastDownloadTransferError(
        `Podcast server returned HTTP ${response.status}.`,
        `The audio URL returned HTTP ${response.status}. Check the URL or try another source.`,
      );
    }
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new PodcastDownloadTransferError(
        `Podcast server returned unexpected HTTP ${response.status}.`,
        "The podcast host did not send a complete audio response. Check the audio URL or try another source.",
      );
    }
    await writeResponseStream(
      adapter,
      partialPath,
      response,
      signal,
      onProgress,
    );
    if (await adapter.exists(targetPath)) {
      throw new PodcastDownloadTransferError(
        "Podcast audio already exists at the download path.",
        "This episode is already saved for offline listening.",
      );
    }

    signal.throwIfAborted();
    onCommit();
    await adapter.rename(partialPath, targetPath);
    moved = true;
  } catch (error) {
    if (!moved) {
      try {
        if (await adapter.exists(partialPath)) {
          await adapter.remove(partialPath);
        }
      } catch (error) {
        throw new PodcastDownloadCleanupError(partialPath, error);
      }
    }
    throw error;
  }
}
