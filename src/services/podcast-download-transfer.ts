import { requestUrl, requireApiVersion, type App } from "obsidian";

const DOWNLOAD_CHUNK_SIZE = 4 * 1024 * 1024;
const MAX_DOWNLOAD_SIZE = 2 * 1024 * 1024 * 1024;

export interface PodcastDownloadProgress {
  bytesWritten: number;
  totalBytes: number | null;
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
  onProgress: (progress: PodcastDownloadProgress) => void,
): Promise<void> {
  const adapter = vault.adapter;
  if (!requireApiVersion("1.12.3")) {
    const response = await requestUrl({ url, method: "GET" });
    assertWithinLimit(response.arrayBuffer.byteLength);
    await vault.createBinary(targetPath, response.arrayBuffer);
    onProgress({
      bytesWritten: response.arrayBuffer.byteLength,
      totalBytes: response.arrayBuffer.byteLength,
    });
    return;
  }

  const partialPath = partialPathFor(targetPath);
  let moved = false;
  let bytesWritten = 0;
  let totalBytes: number | null = null;
  try {
    for (;;) {
      const response = await requestRange(url, bytesWritten);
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
      bytesWritten = progress.bytesWritten;
      totalBytes = progress.totalBytes;
      onProgress({ bytesWritten, totalBytes });
      if (progress.complete) break;
    }

    await finalizePartial(
      adapter,
      partialPath,
      targetPath,
      bytesWritten,
      totalBytes,
    );
    moved = true;
  } finally {
    if (!moved && (await adapter.exists(partialPath))) {
      await adapter.remove(partialPath);
    }
  }
}

async function requestRange(
  url: string,
  bytesWritten: number,
): Promise<DownloadResponse> {
  return (await requestUrl({
    url,
    method: "GET",
    headers: {
      Range: `bytes=${bytesWritten}-${bytesWritten + DOWNLOAD_CHUNK_SIZE - 1}`,
    },
  })) as unknown as DownloadResponse;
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

async function finalizePartial(
  adapter: App["vault"]["adapter"],
  partialPath: string,
  targetPath: string,
  bytesWritten: number,
  totalBytes: number | null,
): Promise<void> {
  if (totalBytes !== null && bytesWritten !== totalBytes) {
    throw new Error(
      `Incomplete podcast download: received ${bytesWritten} of ${totalBytes} bytes.`,
    );
  }
  if (bytesWritten === 0) {
    throw new Error("Podcast server returned an empty audio file.");
  }
  if (await adapter.exists(targetPath)) {
    throw new Error("Podcast audio already exists at the download path.");
  }
  await adapter.rename(partialPath, targetPath);
}

function assertWithinLimit(byteLength: number): void {
  if (byteLength > MAX_DOWNLOAD_SIZE) {
    throw new Error("Podcast download exceeds the 2 GiB size limit.");
  }
}
