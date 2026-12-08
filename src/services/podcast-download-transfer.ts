import { requestUrl, requireApiVersion, type App } from "obsidian";

const DOWNLOAD_CHUNK_SIZE = 4 * 1024 * 1024;
const MAX_DOWNLOAD_SIZE = 2 * 1024 * 1024 * 1024;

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

interface DownloadResponse {
  status: number;
  headers: Record<string, string>;
  arrayBuffer: ArrayBuffer;
}

interface TransferProgress extends PodcastDownloadProgress {
  complete: boolean;
}

function headerValue(
  headers: Record<string, string>,
  name: string,
): string | undefined {
  const key = Object.keys(headers).find(
    (candidate) => candidate.toLowerCase() === name.toLowerCase(),
  );
  return key ? headers[key] : undefined;
}

function rangeTotal(response: DownloadResponse): number | null {
  const contentRange = headerValue(response.headers, "content-range");
  const match = contentRange?.match(/^bytes\s+\d+-\d+\/(\d+)$/i);
  if (match?.[1]) {
    const total = Number.parseInt(match[1], 10);
    return Number.isSafeInteger(total) && total > 0 ? total : null;
  }
  if (response.status === 206) return null;
  const contentLength = headerValue(response.headers, "content-length");
  const total = contentLength ? Number.parseInt(contentLength, 10) : NaN;
  return Number.isSafeInteger(total) && total > 0 ? total : null;
}

function rangeStart(response: DownloadResponse): number | null {
  const contentRange = headerValue(response.headers, "content-range");
  const match = contentRange?.match(/^bytes\s+(\d+)-\d+\//i);
  if (!match?.[1]) return null;
  const start = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(start) ? start : null;
}

function partialPathFor(targetPath: string): string {
  const slash = targetPath.lastIndexOf("/");
  const folder = targetPath.slice(0, slash + 1);
  const name = targetPath.slice(slash + 1);
  const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `${folder}.${token}.${name}.podcast-partial`;
}

export async function downloadPodcastAudio(
  vault: App["vault"],
  url: string,
  targetPath: string,
  { signal, onProgress, onCommit }: TransferOptions,
): Promise<void> {
  const adapter = vault.adapter;
  const request = podcastRequester(url, signal);
  signal.throwIfAborted();
  if (!requireApiVersion("1.12.3")) {
    const response = await request();
    signal.throwIfAborted();
    assertWithinLimit(response.arrayBuffer.byteLength);
    onProgress({
      bytesWritten: response.arrayBuffer.byteLength,
      totalBytes: response.arrayBuffer.byteLength,
    });
    signal.throwIfAborted();
    onCommit();
    await vault.createBinary(targetPath, response.arrayBuffer);
    return;
  }

  const partialPath = partialPathFor(targetPath);
  let moved = false;
  let bytesWritten = 0;
  let totalBytes: number | null = null;
  try {
    for (;;) {
      signal.throwIfAborted();
      const response = await request(bytesWritten);
      signal.throwIfAborted();
      if (response.status === 416) break;
      const progress =
        response.status === 200
          ? await writeWholeResponse(
              adapter,
              response,
              partialPath,
              bytesWritten,
            )
          : await writeRangeResponse(
              adapter,
              response,
              partialPath,
              bytesWritten,
            );
      signal.throwIfAborted();
      bytesWritten = progress.bytesWritten;
      totalBytes = progress.totalBytes;
      onProgress({ bytesWritten, totalBytes });
      if (progress.complete) break;
    }

    assertCompleteTransfer(bytesWritten, totalBytes);
    if (await adapter.exists(targetPath)) {
      throw new Error("Podcast audio already exists at the download path.");
    }
    signal.throwIfAborted();
    onCommit();
    await adapter.rename(partialPath, targetPath);
    moved = true;
  } finally {
    if (!moved && (await adapter.exists(partialPath))) {
      await adapter.remove(partialPath);
    }
  }
}

function podcastRequester(url: string, signal: AbortSignal) {
  let useNativeRequest = false;
  return async (start?: number): Promise<DownloadResponse> => {
    signal.throwIfAborted();
    const headers =
      start === undefined
        ? undefined
        : { Range: `bytes=${start}-${start + DOWNLOAD_CHUNK_SIZE - 1}` };
    if (!useNativeRequest) {
      const response = await fetchPodcastResponse(url, headers, signal);
      if (response) return response;
      useNativeRequest = true;
    }
    signal.throwIfAborted();
    return requestUrl({ url, method: "GET", ...(headers && { headers }) });
  };
}

async function fetchPodcastResponse(
  url: string,
  headers: Record<string, string> | undefined,
  signal: AbortSignal,
): Promise<DownloadResponse | null> {
  let response: Response;
  try {
    response = await window.fetch(url, {
      headers,
      signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof TypeError)) throw error;
    // Podcast hosts may reject cross-origin requests. Keep the Obsidian route.
    return null;
  }

  // Some hosts allow the request but do not expose Content-Range to JavaScript.
  if (response.status === 206 && !response.headers.has("content-range")) {
    await response.body?.cancel();
    return null;
  }
  if (response.status !== 416 && !response.ok) {
    await response.body?.cancel();
    throw new Error(`Podcast server returned HTTP ${response.status}.`);
  }
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers.entries()),
    arrayBuffer: await response.arrayBuffer(),
  };
}

async function writeWholeResponse(
  adapter: App["vault"]["adapter"],
  response: DownloadResponse,
  partialPath: string,
  bytesWritten: number,
): Promise<TransferProgress> {
  const chunk = response.arrayBuffer;
  assertWithinLimit(chunk.byteLength);
  if (bytesWritten > 0 && (await adapter.exists(partialPath))) {
    await adapter.remove(partialPath);
  }
  const totalBytes = rangeTotal(response) ?? chunk.byteLength;
  await adapter.writeBinary(partialPath, chunk);
  return { bytesWritten: chunk.byteLength, totalBytes, complete: true };
}

async function writeRangeResponse(
  adapter: App["vault"]["adapter"],
  response: DownloadResponse,
  partialPath: string,
  bytesWritten: number,
): Promise<TransferProgress> {
  if (!requireApiVersion("1.12.3")) {
    throw new Error(
      "Ranged podcast downloads require Obsidian 1.12.3 or newer.",
    );
  }
  if (response.status !== 206) {
    throw new Error(`Podcast server returned HTTP ${response.status}.`);
  }
  const actualStart = rangeStart(response);
  if (actualStart !== null && actualStart !== bytesWritten) {
    throw new Error("Podcast server returned a mismatched byte range.");
  }
  const chunk = response.arrayBuffer;
  assertWithinLimit(chunk.byteLength);
  const totalBytes = rangeTotal(response);
  if (totalBytes !== null) assertWithinLimit(totalBytes);
  const nextBytesWritten = bytesWritten + chunk.byteLength;
  assertWithinLimit(nextBytesWritten);
  if (bytesWritten === 0) await adapter.writeBinary(partialPath, chunk);
  else await adapter.appendBinary(partialPath, chunk);
  const complete =
    (totalBytes !== null && nextBytesWritten >= totalBytes) ||
    (totalBytes === null && chunk.byteLength < DOWNLOAD_CHUNK_SIZE);
  return { bytesWritten: nextBytesWritten, totalBytes, complete };
}

function assertCompleteTransfer(
  bytesWritten: number,
  totalBytes: number | null,
): void {
  if (totalBytes !== null && bytesWritten !== totalBytes) {
    throw new Error(
      `Incomplete podcast download: received ${bytesWritten} of ${totalBytes} bytes.`,
    );
  }
  if (bytesWritten === 0) {
    throw new Error("Podcast server returned an empty audio file.");
  }
}

function assertWithinLimit(byteLength: number): void {
  if (byteLength > MAX_DOWNLOAD_SIZE) {
    throw new Error("Podcast download exceeds the 2 GiB size limit.");
  }
}
