// Serves the committed fixture files over HTTP for manual testing, so a
// scenario that needs the Reader to fetch an article page, or a card to load a
// tracking counter, can point at a file owned by this repository instead of an
// off-repo server. It also answers one synthesized feed whose request headers
// it prints, so a tester can see what the plugin claims to be when it fetches.
// See docs/development/fixture-vault/fixture-server.md.
//
//   npm run fixture:serve
//   node scripts/fixture-server.mjs [--port <port>] [--host <host>]
//                                    [--log <path> | --no-log]
//
// Dependency-free: it uses Node's built-in http module. It serves the .html
// pages and .gif/.png images directly inside the pages folder, plus the one
// feed address the seed data points at, on the host and port that data uses.
//
// Every line it prints is also appended to `fixture-server.log` in the
// repository root, so a manual test drive keeps a log that outlives the
// process instead of only a terminal transcript. `--log <path>` writes
// elsewhere, `--no-log` prints only.

import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { Buffer } from "node:buffer";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  EMPTY_DESCRIPTION_PAGE,
  FIXTURE_FEED_PATH,
  FIXTURE_PAGES_DIR,
  FIXTURE_SERVER_HOST,
  FIXTURE_SERVER_PORT,
  PODCAST_AUDIO_PATH,
  PODCAST_AUDIO_SAMPLE_RATE,
  PODCAST_AUDIO_SECONDS,
  podcastAudioByteLength,
} from "./generate-fixture-vault.mjs";
import { gauntletResponse } from "./gauntlet-feeds.mjs";

// The committed files the server answers for, by extension, with the content
// type each one is served as. HTML backs the "Article with no feed
// description" scenario (#975); the images back the tracking-counter
// scenarios (#1169), whose counter only reproduces the defect when it loads.
const CONTENT_TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".gif", "image/gif"],
  [".png", "image/png"],
]);

// One file name with an allowed extension, at the folder root: no slashes, so
// a path or `..` can never escape the folder.
const SERVED_FILE_PATTERN = /^\/([A-Za-z0-9._-]+)(\.[A-Za-z0-9]+)$/;

/**
 * The headers a request can use to describe itself as a browser. A request that
 * claims to be Chrome without sending the `sec-ch-ua` family is the mismatch an
 * anti-bot filter reads as "not really a browser"; printing all four makes that
 * visible.
 */
const IDENTITY_HEADERS = [
  "user-agent",
  "sec-ch-ua",
  "sec-ch-ua-mobile",
  "sec-ch-ua-platform",
];

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Where the server appends its own log when no `--log` is given: next to the
 * package manifest, so a test drive leaves the log beside the build it ran.
 */
export const DEFAULT_LOG_PATH = join(REPO_ROOT, "fixture-server.log");

/** The CLI usage, printed when a flag is malformed and in the module comment. */
export const SERVER_USAGE =
  "usage: node scripts/fixture-server.mjs [--port <port>] [--host <host>] " +
  "[--log <path> | --no-log]";

/**
 * Reads the command-line flags into the options `startFixtureServer` takes plus
 * the log destination. `logPath` is the repository-root log by default and null
 * after `--no-log`; a relative `--log` path is resolved against the working
 * directory, as a command-line path is. Kept pure and exported, so the flags are
 * tested without starting a server.
 */
export function parseServerArgs(argv = []) {
  const options = {
    port: undefined,
    host: undefined,
    logPath: DEFAULT_LOG_PATH,
  };

  const valueAfter = (index, flag) => {
    const value = argv[index];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`${flag} needs a value\n${SERVER_USAGE}`);
    }
    return value;
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--no-log") {
      options.logPath = null;
    } else if (arg === "--log") {
      options.logPath = resolve(valueAfter((index += 1), "--log"));
    } else if (arg === "--port") {
      const port = Number(valueAfter((index += 1), "--port"));
      if (!Number.isInteger(port) || port < 0) {
        throw new Error(`--port needs a port number\n${SERVER_USAGE}`);
      }
      options.port = port;
    } else if (arg === "--host") {
      options.host = valueAfter((index += 1), "--host");
    } else {
      throw new Error(`unknown argument: ${arg}\n${SERVER_USAGE}`);
    }
  }

  return options;
}

/**
 * The default sink: the terminal. It looks `console.log` up per line rather than
 * capturing it, so a test that replaces `console.log` after the server started
 * still receives the lines the server prints.
 */
function consoleLog(line) {
  console.log(line);
}

/**
 * The sink `main()` hands the server: every line still reaches the terminal, and
 * also the log file when there is one. Appending synchronously per line means a
 * stopped process has already written what it printed — the reason the log
 * exists. A write that fails is reported, not thrown: logging must never take
 * the server down mid-test.
 */
export function createRequestLog(logPath, print = consoleLog) {
  return (line) => {
    print(line);
    if (!logPath) return;
    try {
      appendFileSync(logPath, `${line}\n`);
    } catch (error) {
      print(
        `Could not append to ${logPath}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  };
}

/**
 * Maps a request path to a committed fixture file, or null when it names no
 * servable file in the folder. Only a bare `<name>.<ext>` at the folder root
 * is served: the request is matched against the folder's own listing, and the
 * file path is built from that listing, so no part of the request ever reaches
 * the path.
 */
export function resolveFixtureFile(requestPath) {
  const [pathname = ""] = requestPath.split(/[?#]/);
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  const match = SERVED_FILE_PATTERN.exec(decoded);
  if (!match) return null;
  const extension = match[2];
  const contentType = CONTENT_TYPES.get(extension.toLowerCase());
  if (!contentType) return null;

  const requested = decoded.slice(1);
  const name = listFixtureFiles().find((file) => file === requested);
  return name
    ? { name, file: join(FIXTURE_PAGES_DIR, name), contentType }
    : null;
}

/**
 * A synthesized article page that is heavy to parse but light to read: its
 * `<head>` declares an `og:image` and everything after it is bulk body markup
 * (nested containers, linked images with srcsets, long paragraphs). It backs the
 * check that a cover fetch does not parse a whole article page on the main
 * thread (#1702). Nothing large is committed; the server builds it per request,
 * and a changing `n` query keeps requests from sharing one in-flight fetch.
 */
export const HEAVY_ARTICLE_PATH = "/heavy-article";
const HEAVY_ARTICLE_DEFAULT_KB = 1500;
const HEAVY_ARTICLE_MAX_KB = 8192;

/** Whether a request path names the synthesized heavy page. A query is ignored. */
export function isHeavyArticlePath(requestPath) {
  const [pathname = ""] = String(requestPath).split(/[?#]/);
  return pathname === HEAVY_ARTICLE_PATH;
}

/** The size, in KiB, the request asks for through `?kb=`, bounded. */
export function heavyArticleSizeKb(requestPath) {
  const query = String(requestPath).split("?")[1] ?? "";
  const requested = Number(new URLSearchParams(query).get("kb"));
  if (!Number.isFinite(requested) || requested <= 0) {
    return HEAVY_ARTICLE_DEFAULT_KB;
  }
  return Math.min(Math.floor(requested), HEAVY_ARTICLE_MAX_KB);
}

/** The heavy page at about `kb` KiB, its og:image served from `origin`. */
export function heavyArticleHtml(origin, kb = HEAVY_ARTICLE_DEFAULT_KB) {
  const head =
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<title>Heavy article (fixture)</title>` +
    `<meta property="og:image" content="${origin}/og-image.png">` +
    `<meta property="og:title" content="Heavy article (fixture)">` +
    `</head><body>`;
  const block = (index) =>
    `<div class="wrap outer-${index % 7}"><div class="inner"><section>` +
    `<h2>Section ${index}</h2>` +
    `<p>${"Lantern velvet cedar marble river engine. ".repeat(6)}` +
    `<a href="/related/${index}">related ${index}</a></p>` +
    `<figure><img src="/img/${index}.jpg" srcset="/img/${index}-1x.jpg 1x, /img/${index}-2x.jpg 2x" alt="">` +
    `<figcaption>Figure ${index}</figcaption></figure>` +
    `</section></div></div>\n`;
  const target = kb * 1024;
  let html = head;
  for (let index = 0; html.length < target; index += 1) html += block(index);
  return `${html}</body></html>`;
}

/**
 * Whether a request path names the podcast tone. A query is ignored.
 */
export function isPodcastAudioPath(requestPath) {
  const [pathname = ""] = String(requestPath).split(/[?#]/);
  return pathname === PODCAST_AUDIO_PATH;
}

/**
 * How fast the tone is trickled by default. A podcast episode has to stay in
 * flight long enough for a tester to start the download, play the episode, and
 * have the transfer land mid-episode (#1929).
 */
export const DEFAULT_AUDIO_BYTES_PER_SECOND = 128 * 1024;
export const MAX_SYNTHETIC_AUDIO_SIZE_MIB = Math.floor(
  0xffffffff / (1024 * 1024),
);

export function* createSyntheticPodcastAudioChunks(
  start,
  length,
  totalBytes,
  chunkBytes = 256 * 1024,
) {
  const header = createPodcastWavHeader(totalBytes);
  for (let offset = 0; offset < length; offset += chunkBytes) {
    const size = Math.min(chunkBytes, length - offset);
    const absoluteOffset = start + offset;
    const chunk = Buffer.alloc(size);
    if (absoluteOffset < header.length) {
      header.copy(
        chunk,
        0,
        absoluteOffset,
        Math.min(header.length, absoluteOffset + size),
      );
    }
    const dataStart = Math.max(absoluteOffset, header.length);
    const dataEnd = absoluteOffset + size;
    let sampleByteOffset =
      header.length + Math.floor((dataStart - header.length) / 2) * 2;
    for (; sampleByteOffset < dataEnd; sampleByteOffset += 2) {
      const sampleIndex = (sampleByteOffset - header.length) / 2;
      const sample = Math.sin(
        (2 * Math.PI * 220 * sampleIndex) / PODCAST_AUDIO_SAMPLE_RATE,
      );
      const sampleValue = Math.round(sample * 3000);
      for (let byteIndex = 0; byteIndex < 2; byteIndex += 1) {
        const absoluteByteOffset = sampleByteOffset + byteIndex;
        if (absoluteByteOffset >= dataStart && absoluteByteOffset < dataEnd) {
          chunk[absoluteByteOffset - absoluteOffset] =
            (sampleValue >> (byteIndex * 8)) & 0xff;
        }
      }
    }
    yield chunk;
  }
}

let podcastAudioCache = null;

/**
 * The seeded podcast's audio: a soft tone, synthesized rather than committed, so
 * the repository carries no binary and the length can follow the seed. It is
 * cached, because a ten-minute PCM tone is several megabytes of samples.
 */
export function podcastAudioWav(seconds = PODCAST_AUDIO_SECONDS) {
  if (seconds === PODCAST_AUDIO_SECONDS && podcastAudioCache) {
    return podcastAudioCache;
  }

  const sampleCount = Math.floor(seconds * PODCAST_AUDIO_SAMPLE_RATE);
  const dataSize = sampleCount * 2;
  const buffer = Buffer.alloc(podcastAudioByteLength(seconds));
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(PODCAST_AUDIO_SAMPLE_RATE, 24);
  buffer.writeUInt32LE(PODCAST_AUDIO_SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataSize, 40);
  for (let index = 0; index < sampleCount; index += 1) {
    const sample = Math.sin(
      (2 * Math.PI * 220 * index) / PODCAST_AUDIO_SAMPLE_RATE,
    );
    buffer.writeInt16LE(Math.round(sample * 3000), 44 + index * 2);
  }

  if (seconds === PODCAST_AUDIO_SECONDS) podcastAudioCache = buffer;
  return buffer;
}

/**
 * The byte slice a `Range` header asks for, or null when the request wants the
 * whole body. A media element asks for ranges to seek, so answering them is what
 * makes the seeded episode scrubbable.
 */
export function parseByteRange(rangeHeader, totalBytes) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader ?? "").trim());
  if (!match) return null;
  const [, rawStart = "", rawEnd = ""] = match;
  if (!rawStart && !rawEnd) return null;

  const start = rawStart
    ? Number(rawStart)
    : Math.max(0, totalBytes - Number(rawEnd));
  const end = rawEnd
    ? Math.min(Number(rawEnd), totalBytes - 1)
    : totalBytes - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (start >= totalBytes) return { start, end, unsatisfiable: true };
  if (start > end) return null;
  return { start, end, unsatisfiable: false };
}

/** Serves the tone, honoring a byte range and trickling it at `bytesPerSecond`. */
function sendPodcastAudio(request, response, bytesPerSecond, log = consoleLog) {
  const rangeHeader = request.headers.range ?? "(whole body)";
  const stamp = new Date().toISOString();
  const query = new URL(request.url ?? "/", "http://localhost").searchParams;
  const rawSizeMiB = query.get("sizeMiB");
  const sizeMiB = rawSizeMiB === null ? null : Number(rawSizeMiB);
  if (
    rawSizeMiB !== null &&
    (!Number.isSafeInteger(sizeMiB) ||
      sizeMiB <= 0 ||
      sizeMiB > MAX_SYNTHETIC_AUDIO_SIZE_MIB)
  ) {
    response.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    response.end(
      `sizeMiB must be an integer between 1 and ${MAX_SYNTHETIC_AUDIO_SIZE_MIB}.\n`,
    );
    return;
  }
  const isSynthetic = sizeMiB !== null;
  const totalBytes = isSynthetic
    ? sizeMiB * 1024 * 1024
    : podcastAudioWav().byteLength;
  const body = isSynthetic ? null : podcastAudioWav();
  const range = parseByteRange(request.headers.range, totalBytes);
  if (range?.unsatisfiable) {
    response.writeHead(416, {
      "content-range": `bytes */${totalBytes}`,
      "content-length": "0",
    });
    response.end();
    log(
      `GET ${request.url ?? ""} -> 416 (fixture podcast audio, range=${rangeHeader}) at ${stamp}`,
    );
    return;
  }

  const start = range?.start ?? 0;
  const end = range?.end ?? totalBytes - 1;
  const sliceLength = end - start + 1;
  const slice = body?.subarray(start, end + 1) ?? null;
  const headers = {
    "access-control-allow-origin": "*",
    "access-control-expose-headers": "Content-Length, Content-Range",
    "content-type": "audio/wav",
    "accept-ranges": "bytes",
  };
  if (query.get("unknownLength") !== "1")
    headers["content-length"] = String(sliceLength);
  if (range) {
    headers["content-range"] = `bytes ${start}-${end}/${totalBytes}`;
  }
  response.writeHead(range ? 206 : 200, headers);
  // The range makes the request self-describing: a media element asks for a
  // bounded window, while the downloader asks for chunks of at most 4 MiB.
  log(
    `GET ${request.url ?? ""} -> ${range ? 206 : 200} (fixture podcast audio, ${sliceLength} bytes, range=${rangeHeader}) at ${stamp}`,
  );

  if (
    !isSynthetic &&
    (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0)
  ) {
    response.end(slice);
    return;
  }

  const chunkBytes = isSynthetic
    ? 256 * 1024
    : Math.max(1024, Math.floor(bytesPerSecond / 10));
  const syntheticChunks = isSynthetic
    ? createSyntheticPodcastAudioChunks(
        start,
        sliceLength,
        totalBytes,
        chunkBytes,
      )
    : null;
  const delayMs =
    Number.isFinite(bytesPerSecond) && bytesPerSecond > 0
      ? Math.max(1, Math.floor((chunkBytes / bytesPerSecond) * 1000))
      : 0;
  let offset = 0;
  let timer;
  let waitingForDrain = false;
  let continueAfterDrain;
  const cleanup = () => {
    if (timer) clearTimeout(timer);
    if (waitingForDrain && continueAfterDrain) {
      response.off("drain", continueAfterDrain);
    }
    response.off("close", cleanup);
  };
  response.once("close", cleanup);
  const makeChunk = (length) => {
    if (slice) return slice.subarray(offset, offset + length);
    return syntheticChunks.next().value;
  };
  const writeNext = () => {
    if (response.writableEnded || response.destroyed || response.closed)
      return cleanup();
    const length = Math.min(chunkBytes, sliceLength - offset);
    const chunk = makeChunk(length);
    offset += length;
    if (offset >= sliceLength) {
      response.write(chunk);
      response.end();
      cleanup();
      return;
    }
    const continueWriting = () => {
      waitingForDrain = false;
      continueAfterDrain = undefined;
      if (Number.isFinite(bytesPerSecond) && bytesPerSecond > 0) {
        timer = setTimeout(writeNext, delayMs);
      } else setTimeout(writeNext, 0);
    };
    if (response.write(chunk)) continueWriting();
    else {
      waitingForDrain = true;
      continueAfterDrain = continueWriting;
      response.once("drain", continueWriting);
    }
  };
  writeNext();
}

export function createPodcastWavHeader(totalBytes) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(totalBytes - 8, 4);
  header.write("WAVEfmt ", 8, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(PODCAST_AUDIO_SAMPLE_RATE, 24);
  header.writeUInt32LE(PODCAST_AUDIO_SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(totalBytes - header.length, 40);
  return header;
}

/** The servable files directly inside the pages folder, read per request. */
function listFixtureFiles() {
  try {
    return readdirSync(FIXTURE_PAGES_DIR, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isFile() &&
          CONTENT_TYPES.has(extname(entry.name).toLowerCase()),
      )
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

/** Whether a request path names the synthesized feed. A query is ignored. */
export function isFixtureFeedPath(requestPath) {
  const [pathname = ""] = String(requestPath).split(/[?#]/);
  return pathname === FIXTURE_FEED_PATH;
}

/**
 * What the request said about itself, one indented line per identity header, so
 * the terminal shows the request the plugin actually made. A header the request
 * omitted reads `(not sent)`: telling that apart from an override is the point
 * of this fixture.
 */
export function describeRequestIdentity(headers) {
  return IDENTITY_HEADERS.map((name) => {
    const value = headers?.[name];
    return `    ${name}: ${value === undefined ? "(not sent)" : value}`;
  }).join("\n");
}

/**
 * The feed the seeded "User-Agent echo (fixture)" feed points at. `origin` is
 * the address the request came in on, so the links match whichever port the
 * server is listening on.
 */
export function fixtureFeedXml(origin) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>User-Agent echo (fixture)</title>
    <link>${origin}/</link>
    <description>Served by the fixture server, which prints the request's identity headers.</description>
    <item>
      <title>First echoed article</title>
      <link>${origin}/echoed/1</link>
      <guid>${origin}/echoed/1</guid>
      <pubDate>Wed, 02 Sep 2026 12:00:00 GMT</pubDate>
      <description>Refresh this feed with the fixture server running and read the terminal.</description>
    </item>
    <item>
      <title>Second echoed article</title>
      <link>${origin}/echoed/2</link>
      <guid>${origin}/echoed/2</guid>
      <pubDate>Tue, 01 Sep 2026 12:00:00 GMT</pubDate>
      <description>The second item, so the feed has more than one entry.</description>
    </item>
  </channel>
</rss>`;
}

/**
 * A server that answers each request from the fixture pages folder. `log` is
 * where the line for each request goes: `console.log` unless a caller passes its
 * own sink (a test, or the file-teeing log `main()` builds). `gauntlet` says
 * what the release gauntlet's feeds hold; a caller raises its `round` while the
 * server runs to publish new articles, and `delayMs` to keep a refresh waiting;
 * `pending` then counts the answers still due.
 */
export function createFixtureServer({
  audioBytesPerSecond = DEFAULT_AUDIO_BYTES_PER_SECOND,
  log = consoleLog,
  gauntlet = {},
} = {}) {
  return createServer((request, response) => {
    const requestPath = request.url ?? "/";
    const host =
      request.headers.host ?? `${FIXTURE_SERVER_HOST}:${FIXTURE_SERVER_PORT}`;
    const origin = `http://${host}`;

    if (request.method === "GET" && isFixtureFeedPath(requestPath)) {
      const body = fixtureFeedXml(origin);
      response.writeHead(200, {
        "content-type": "application/rss+xml; charset=utf-8",
        "content-length": String(Buffer.byteLength(body)),
      });
      response.end(body);
      log(`GET ${requestPath} -> 200 (fixture feed)`);
      log(describeRequestIdentity(request.headers));
      return;
    }

    const gauntletPage =
      request.method === "GET"
        ? gauntletResponse(requestPath, { origin, ...gauntlet })
        : null;
    if (gauntletPage) {
      const send = () => {
        response.writeHead(200, {
          "content-type": gauntletPage.contentType,
          "content-length": String(Buffer.byteLength(gauntletPage.body)),
        });
        response.end(gauntletPage.body);
        log(`GET ${requestPath} -> 200 (gauntlet)`);
      };
      if (!gauntlet.delayMs) {
        send();
        return;
      }
      gauntlet.pending = (gauntlet.pending ?? 0) + 1;
      const timer = setTimeout(send, gauntlet.delayMs);
      response.once("close", () => {
        clearTimeout(timer);
        gauntlet.pending -= 1;
      });
      return;
    }

    if (request.method === "GET" && isHeavyArticlePath(requestPath)) {
      const body = heavyArticleHtml(origin, heavyArticleSizeKb(requestPath));
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "content-length": String(Buffer.byteLength(body)),
      });
      response.end(body);
      log(`GET ${requestPath} -> 200 (heavy article page)`);
      return;
    }

    if (request.method === "GET" && isPodcastAudioPath(requestPath)) {
      sendPodcastAudio(request, response, audioBytesPerSecond, log);
      return;
    }

    const file =
      request.method === "GET" ? resolveFixtureFile(requestPath) : null;

    if (!file) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("Not found\n");
      return;
    }

    const body = readFileSync(file.file);
    response.writeHead(200, {
      "content-type": file.contentType,
      "content-length": String(body.byteLength),
    });
    response.end(body);
    log(`GET ${requestPath} -> 200 (${file.name})`);
    log(describeRequestIdentity(request.headers));
  });
}

/** Starts the server and resolves with it once it is listening. */
export function startFixtureServer({
  port = FIXTURE_SERVER_PORT,
  host = FIXTURE_SERVER_HOST,
  audioBytesPerSecond = DEFAULT_AUDIO_BYTES_PER_SECOND,
  log = consoleLog,
  gauntlet = {},
} = {}) {
  const server = createFixtureServer({ audioBytesPerSecond, log, gauntlet });
  return new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once("error", onError);
    server.listen(port, host, () => {
      server.off("error", onError);
      resolve(server);
    });
  });
}

async function main() {
  try {
    const {
      port: requestedPort,
      host,
      logPath,
    } = parseServerArgs(process.argv.slice(2));
    const log = createRequestLog(logPath);
    const server = await startFixtureServer({ port: requestedPort, host, log });
    const address = server.address();
    const port =
      address && typeof address === "object"
        ? address.port
        : FIXTURE_SERVER_PORT;
    log(
      `Serving fixture pages from ${FIXTURE_PAGES_DIR}\n` +
        `  http://${FIXTURE_SERVER_HOST}:${port}/${EMPTY_DESCRIPTION_PAGE}\n` +
        `  http://${FIXTURE_SERVER_HOST}:${port}${FIXTURE_FEED_PATH}\n` +
        "Each request prints the identity headers it carried.\n" +
        (logPath
          ? `Logging to ${logPath}\n`
          : "Not writing a log file (--no-log).\n") +
        "Press Ctrl+C to stop.",
    );
  } catch (error) {
    console.error(
      `Could not start the fixture server: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
