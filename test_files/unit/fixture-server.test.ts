import { Buffer } from "node:buffer";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { request, type IncomingHttpHeaders, type Server } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { Readability } from "@mozilla/readability";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  COUNTER_IMAGE_FILE,
  CREDIT_CAPTION_HERO_FILE,
  CREDIT_CAPTION_HERO_URL,
  CREDIT_CAPTION_LINK,
  CREDIT_CAPTION_PAGE,
  EMPTY_DESCRIPTION_LINK,
  EMPTY_DESCRIPTION_PAGE,
  FEED_ADVERTISING_PAGE,
  FIXTURE_FEED_PATH,
  FIXTURE_FEED_URL,
  FIXTURE_PAGES_DIR,
  FIXTURE_SERVER_ORIGIN,
  OG_IMAGE_BODY_FILE,
  OG_IMAGE_BODY_URL,
  OG_IMAGE_FILE,
  OG_IMAGE_HERO_LINK,
  OG_IMAGE_HERO_PAGE,
  OG_IMAGE_NO_FEED_IMAGE_LINK,
  OG_IMAGE_NO_FEED_IMAGE_PAGE,
  OG_IMAGE_URL,
  PODCAST_AUDIO_PATH,
  podcastAudioByteLength,
  podcastAudioUrl,
  TEMPLATE_DIR,
  URL_PATTERN_PIXEL_FILE,
} from "../../scripts/generate-fixture-vault.mjs";
import {
  createSyntheticPodcastAudioChunks,
  createRequestLog,
  DEFAULT_LOG_PATH,
  describeRequestIdentity,
  HEAVY_ARTICLE_PATH,
  MAX_SYNTHETIC_AUDIO_SIZE_MIB,
  heavyArticleHtml,
  heavyArticleSizeKb,
  isFixtureFeedPath,
  isHeavyArticlePath,
  parseServerArgs,
  podcastAudioWav,
  resolveFixtureFile,
  SERVER_USAGE,
  startFixtureServer,
} from "../../scripts/fixture-server.mjs";
import {
  extractPageImage,
  extractPageMetadata,
  resolveArticleMetadata,
} from "../../src/utils/article-metadata";
import { applyArticleMetadata } from "../../src/utils/article-metadata-persistence";
import { hasMeaningfulArticleContent } from "../../src/utils/reader-html-cleanup";
import { resolveFeedHeroUrl } from "../../src/utils/reader-article-render";
import { isValidFeed } from "../../src/services/feed-parser/feed-validation";
import type { FeedItem } from "../../src/types/types";

// The seeded "Article with no feed description" scenario (#975): the feed ships
// no text, so the Reader must fetch the linked page and store its description.
// These tests keep the seed item, the committed page, and the fixture server
// that serves it in step, without any server outside the repository.

const SHARD_PATH = join(
  TEMPLATE_DIR,
  "rss-dashboard-data",
  "feeds",
  "fx-rss-tech.json",
);

const PAGE_DESCRIPTION =
  "A page description the Reader stores when the feed publishes no description of its own.";

function seededItems(): FeedItem[] {
  const shard = JSON.parse(readFileSync(SHARD_PATH, "utf8")) as {
    items: FeedItem[];
  };
  return shard.items;
}

function seededEmptyDescriptionItem(): FeedItem {
  const item = seededItems().find(
    (entry) => entry.link === EMPTY_DESCRIPTION_LINK,
  );
  if (!item) throw new Error("Seeded empty-description article not found.");
  return item;
}

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map(
        (server) =>
          new Promise<void>((resolve) => server.close(() => resolve())),
      ),
  );
});

function get(
  port: number,
  path: string,
  headers: Record<string, string> = {},
): Promise<{
  status: number;
  body: string;
  contentType: string;
  headers: IncomingHttpHeaders;
}> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, headers }, (res) => {
      const chunks: string[] = [];
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => chunks.push(chunk));
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          body: chunks.join(""),
          contentType: String(res.headers["content-type"] ?? ""),
          headers: res.headers,
        }),
      );
    });
    req.on("error", reject);
    req.end();
  });
}

/** Fetches a path as raw bytes, for the image responses a string read cannot check. */
function getBytes(
  port: number,
  path: string,
): Promise<{ status: number; body: Buffer; contentType: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          body: Buffer.concat(chunks),
          contentType: String(res.headers["content-type"] ?? ""),
        }),
      );
    });
    req.on("error", reject);
    req.end();
  });
}

function streamResponse(
  port: number,
  path: string,
): Promise<{
  status: number;
  bytes: number;
  maxChunkBytes: number;
  header: Buffer;
}> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path }, (res) => {
      let bytes = 0;
      let maxChunkBytes = 0;
      const header = Buffer.alloc(44);
      res.on("data", (chunk: Buffer) => {
        maxChunkBytes = Math.max(maxChunkBytes, chunk.byteLength);
        if (bytes < header.length) {
          chunk.copy(
            header,
            bytes,
            0,
            Math.min(chunk.length, header.length - bytes),
          );
        }
        bytes += chunk.byteLength;
        res.pause();
        setTimeout(() => res.resume(), 1);
      });
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          bytes,
          maxChunkBytes,
          header,
        }),
      );
    });
    req.on("error", reject);
    req.end();
  });
}

function portOf(server: Server): number {
  const address = server.address();
  if (!address || typeof address !== "object") {
    throw new Error("Fixture server did not report a listening address.");
  }
  return address.port;
}

async function listeningPort(
  options: {
    audioBytesPerSecond?: number;
    log?: (line: string) => void;
  } = {},
): Promise<number> {
  const server = await startFixtureServer({ port: 0, ...options });
  servers.push(server);
  return portOf(server);
}

describe("Empty-description fixture scenario (#975)", () => {
  it("seeds an article whose feed ships no text and links to the page", () => {
    const item = seededEmptyDescriptionItem();

    expect(item.description).toBe("");
    expect(item.content).toBe("");
    expect(item.summary).toBe("");
  });

  it("stores the fetched page's description on the seeded article", () => {
    const item = seededEmptyDescriptionItem();
    const html = readFileSync(
      join(FIXTURE_PAGES_DIR, EMPTY_DESCRIPTION_PAGE),
      "utf8",
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    // Read the head metadata before Readability mutates the document, as the
    // reader's own fetch does.
    const pageMetadata = extractPageMetadata(doc);
    const article = new Readability(doc).parse();
    const articleHtml = article?.content ?? "";

    expect(
      resolveArticleMetadata(pageMetadata, { title: item.title, articleHtml })
        .description,
    ).toBe(PAGE_DESCRIPTION);
    // The reader persists the metadata only when the page also yields a real
    // article body, so the page must clear that bar too.
    expect(hasMeaningfulArticleContent(articleHtml)).toBe(true);

    const update = applyArticleMetadata(item, pageMetadata, articleHtml);
    expect(update?.publisherDescription).toBe(PAGE_DESCRIPTION);
    expect(item.publisherDescription).toBe(PAGE_DESCRIPTION);
  });

  it("serves the page over HTTP and 404s anything else", async () => {
    const port = await listeningPort();

    const page = await get(port, `/${EMPTY_DESCRIPTION_PAGE}`);
    expect(page.status).toBe(200);
    expect(page.contentType).toContain("text/html");
    expect(page.body).toContain(PAGE_DESCRIPTION);

    const missing = await get(port, "/not-a-page.html");
    expect(missing.status).toBe(404);
  });
});

// The seeded "Article with a duplicate lead photo credit" scenario (#1305): a
// caption-only <figure> whose credit the publisher repeats as a paragraph above
// the body, with a hero set. These tests keep the seed item, the committed page,
// and the fixture server in step.
describe("Duplicate lead photo credit fixture scenario (#1305)", () => {
  function seededCreditCaptionItem(): FeedItem {
    const item = seededItems().find(
      (entry) => entry.link === CREDIT_CAPTION_LINK,
    );
    if (!item) throw new Error("Seeded credit-caption article not found.");
    return item;
  }

  it("seeds an article with a hero that links to the page", () => {
    const item = seededCreditCaptionItem();

    expect(item.coverImage).toBe(CREDIT_CAPTION_HERO_URL);
    // No feed description, so nothing else competes to be the article lead.
    expect(item.description).toBe("");
  });

  it("keeps the caption and both repeated paragraphs in the fetched page", () => {
    const html = readFileSync(
      join(FIXTURE_PAGES_DIR, CREDIT_CAPTION_PAGE),
      "utf8",
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const articleHtml = new Readability(doc).parse()?.content ?? "";

    // The pairing runs on the page's own blocks, so the caption and the three
    // credit paragraphs must survive Readability for the scenario to hold.
    expect(articleHtml).toContain(
      "<figcaption>Photo credit: Jane Doe</figcaption>",
    );
    expect(articleHtml.match(/Photo credit: Jane Doe/g)).toHaveLength(3);
    expect(articleHtml).toContain("Photo credit: John Roe");
  });

  it("serves the page and its hero over HTTP", async () => {
    const port = await listeningPort();

    const page = await get(port, `/${CREDIT_CAPTION_PAGE}`);
    expect(page.status).toBe(200);
    expect(page.contentType).toContain("text/html");
    expect(page.body).toContain("Photo credit: Jane Doe");

    const hero = await getBytes(port, `/${CREDIT_CAPTION_HERO_FILE}`);
    expect(hero.status).toBe(200);
    expect(hero.contentType).toContain("image/png");
  });
});

// The two page-image scenarios (#812): each committed page declares an og:image
// that differs from the first image in its body, so the fetched version's hero
// can be told apart from the body-image fallback. One seeded article also has a
// feed cover, the other has none. These tests keep the seed items, the committed
// pages, and the fixture server in step.
describe("Page-image hero fixture scenarios (#812)", () => {
  function seededItem(link: string): FeedItem {
    const item = seededItems().find((entry) => entry.link === link);
    if (!item) throw new Error(`Seeded article not found for ${link}.`);
    return item;
  }

  it("seeds one article with a feed cover and one without", () => {
    expect(seededItem(OG_IMAGE_HERO_LINK).coverImage).not.toBe("");
    expect(seededItem(OG_IMAGE_NO_FEED_IMAGE_LINK).coverImage).toBe("");
  });

  it("declares a page image that differs from the first body image", () => {
    for (const page of [OG_IMAGE_HERO_PAGE, OG_IMAGE_NO_FEED_IMAGE_PAGE]) {
      const html = readFileSync(join(FIXTURE_PAGES_DIR, page), "utf8");
      const doc = new DOMParser().parseFromString(html, "text/html");
      // Read the declared image before Readability mutates the document, as the
      // reader's own fetch does.
      expect(
        extractPageImage(doc, `${FIXTURE_SERVER_ORIGIN}/${page}`),
        page,
      ).toBe(OG_IMAGE_URL);
      const articleHtml = new Readability(doc).parse()?.content ?? "";
      expect(articleHtml, page).toContain(OG_IMAGE_BODY_FILE);
      expect(articleHtml, page).not.toContain(OG_IMAGE_FILE);
    }
  });

  it("serves the pages and both images over HTTP", async () => {
    const port = await listeningPort();

    for (const page of [OG_IMAGE_HERO_PAGE, OG_IMAGE_NO_FEED_IMAGE_PAGE]) {
      const response = await get(port, `/${page}`);
      expect(response.status, page).toBe(200);
      expect(response.contentType, page).toContain("text/html");
    }

    for (const file of [OG_IMAGE_FILE, OG_IMAGE_BODY_FILE]) {
      const image = await getBytes(port, `/${file}`);
      expect(image.status, file).toBe(200);
      expect(image.contentType, file).toContain("image/png");
    }
  });
});

// The page-cover-fetch scenario (#1354): the card's cover is the page image the
// manual action stores, with its provenance marker, while the item still holds
// the feed's own image. The RSS version's hero must resolve to the feed image;
// the fetched version keeps the page image.
describe("Page cover fetch fixture scenario (#1354)", () => {
  function seededItem(): FeedItem {
    const item = seededItems().find(
      (entry) =>
        entry.title === "Article whose card cover was fetched from the page",
    );
    if (!item) throw new Error("Seeded page-cover article not found.");
    return item;
  }

  it("seeds the card cover from the page with its provenance marker", () => {
    const item = seededItem();

    expect(item.coverImage).toBe(OG_IMAGE_URL);
    expect(item.coverImageFromPage).toBe(true);
    expect(item.image).toBe(OG_IMAGE_BODY_URL);
  });

  it("resolves the RSS hero to the feed's own image, not the page cover", () => {
    expect(resolveFeedHeroUrl(seededItem(), [])).toBe(OG_IMAGE_BODY_URL);
  });
});

// The seeded "User-Agent echo (fixture)" feed (#1162 test drive): refresh it
// with the server running and the terminal prints the headers the fetch sent.
// These tests keep the seed, the address, and the printed lines in step, so the
// check stays usable without a hand-rolled server.
describe("User-Agent echo fixture (#1162)", () => {
  function seededFeed(): { title: string; url: string } {
    const data = JSON.parse(
      readFileSync(
        join(TEMPLATE_DIR, "rss-dashboard-data", "data.json"),
        "utf8",
      ),
    ) as { feeds: Array<{ title: string; url: string }> };
    const feed = data.feeds.find((entry) =>
      entry.url.includes(FIXTURE_FEED_PATH),
    );
    if (!feed) throw new Error("Seeded User-Agent echo feed not found.");
    return feed;
  }

  it("seeds a feed whose address is the fixture server's feed path", () => {
    const feed = seededFeed();

    expect(feed.title).toBe("User-Agent echo (fixture)");
    expect(feed.url).toBe(FIXTURE_FEED_URL);
  });

  it("matches only the feed path, ignoring a query", () => {
    expect(isFixtureFeedPath(FIXTURE_FEED_PATH)).toBe(true);
    expect(isFixtureFeedPath(`${FIXTURE_FEED_PATH}?cache=1`)).toBe(true);
    expect(isFixtureFeedPath(`${FIXTURE_FEED_PATH}/extra`)).toBe(false);
    expect(isFixtureFeedPath(`/${EMPTY_DESCRIPTION_PAGE}`)).toBe(false);
    expect(isFixtureFeedPath("/")).toBe(false);
  });

  it("serves a valid feed at that address", async () => {
    const port = await listeningPort();

    const feed = await get(port, FIXTURE_FEED_PATH);

    expect(feed.status).toBe(200);
    expect(feed.contentType).toContain("application/rss+xml");
    expect(feed.body).toContain("<rss");
    expect(feed.body).toContain("<title>User-Agent echo (fixture)</title>");
    expect(feed.body).toContain(`http://127.0.0.1:${port}/echoed/1`);
  });

  it("prints the identity headers the request carried", async () => {
    const port = await listeningPort();
    const logged: string[] = [];
    const logSpy = vi
      .spyOn(console, "log")
      .mockImplementation((...args: unknown[]) => {
        logged.push(args.map((arg) => String(arg)).join(" "));
      });

    try {
      await get(port, FIXTURE_FEED_PATH, {
        "User-Agent": "rss-dashboard-test/1.0",
        "sec-ch-ua": '"Chromium";v="120"',
      });
    } finally {
      logSpy.mockRestore();
    }

    const output = logged.join("\n");
    expect(output).toContain(`GET ${FIXTURE_FEED_PATH} -> 200 (fixture feed)`);
    expect(output).toContain("user-agent: rss-dashboard-test/1.0");
    expect(output).toContain('sec-ch-ua: "Chromium";v="120"');
    // A header the request omitted must be visibly absent, not blank: that
    // difference is what tells an override apart from no override.
    expect(output).toContain("sec-ch-ua-platform: (not sent)");
  });

  it("reports a missing identity header as not sent", () => {
    expect(describeRequestIdentity({})).toContain("user-agent: (not sent)");
    expect(
      describeRequestIdentity({ "user-agent": "obsidian/1.14.4" }),
    ).toContain("user-agent: obsidian/1.14.4");
  });
});

// The feed-advertising page (#1201): the Add feed and Edit feed dialogs' Load
// must resolve a page address to the feed it advertises, the same one Save adds.
// These tests keep the committed page, its advertised address, and the served
// feed in step, so the dialog can be checked without a hand-rolled server.
describe("Feed-advertising fixture page (#1201)", () => {
  it("is served as a page that is not a feed", async () => {
    const port = await listeningPort();
    const page = await get(port, `/${FEED_ADVERTISING_PAGE}`);

    expect(page.status).toBe(200);
    expect(page.contentType).toContain("text/html");
    expect(page.body).toContain("WordPress");
    expect(isValidFeed(page.body)).toBe(false);
  });

  it("advertises the feed the fixture server serves", async () => {
    const port = await listeningPort();
    const page = await get(port, `/${FEED_ADVERTISING_PAGE}`);

    // Discovery reads the link's href and fetches it, so a rename of the feed
    // path must fail here rather than silently unlink the page from its feed.
    expect(page.body).toContain(`href="${FIXTURE_FEED_PATH}"`);

    const feed = await get(port, FIXTURE_FEED_PATH);
    expect(isValidFeed(feed.body)).toBe(true);
  });
});

describe("Fixture server file mapping (#1169)", () => {
  it("maps only committed pages and images in the pages folder", () => {
    expect(resolveFixtureFile(`/${EMPTY_DESCRIPTION_PAGE}`)).toMatchObject({
      name: EMPTY_DESCRIPTION_PAGE,
      contentType: "text/html; charset=utf-8",
    });
    expect(resolveFixtureFile(`/${CREDIT_CAPTION_PAGE}`)).toMatchObject({
      name: CREDIT_CAPTION_PAGE,
      contentType: "text/html; charset=utf-8",
    });
    expect(resolveFixtureFile(`/${CREDIT_CAPTION_HERO_FILE}`)).toMatchObject({
      name: CREDIT_CAPTION_HERO_FILE,
      contentType: "image/png",
    });
    expect(resolveFixtureFile(`/${OG_IMAGE_HERO_PAGE}`)).toMatchObject({
      name: OG_IMAGE_HERO_PAGE,
      contentType: "text/html; charset=utf-8",
    });
    expect(resolveFixtureFile(`/${OG_IMAGE_NO_FEED_IMAGE_PAGE}`)).toMatchObject(
      {
        name: OG_IMAGE_NO_FEED_IMAGE_PAGE,
        contentType: "text/html; charset=utf-8",
      },
    );
    expect(resolveFixtureFile(`/${OG_IMAGE_FILE}`)).toMatchObject({
      name: OG_IMAGE_FILE,
      contentType: "image/png",
    });
    expect(resolveFixtureFile(`/${OG_IMAGE_BODY_FILE}`)).toMatchObject({
      name: OG_IMAGE_BODY_FILE,
      contentType: "image/png",
    });
    expect(resolveFixtureFile(`/${FEED_ADVERTISING_PAGE}`)).toMatchObject({
      name: FEED_ADVERTISING_PAGE,
      contentType: "text/html; charset=utf-8",
    });
    expect(resolveFixtureFile(`/${COUNTER_IMAGE_FILE}`)).toMatchObject({
      name: COUNTER_IMAGE_FILE,
      contentType: "image/gif",
    });
    expect(resolveFixtureFile(`/${URL_PATTERN_PIXEL_FILE}`)).toMatchObject({
      name: URL_PATTERN_PIXEL_FILE,
      contentType: "image/png",
    });
    expect(resolveFixtureFile("/missing.html")).toBeNull();
    expect(resolveFixtureFile("/fixture-server.mjs")).toBeNull();
    expect(resolveFixtureFile("/../scripts/fixture-server.mjs")).toBeNull();
    expect(resolveFixtureFile("/")).toBeNull();
  });

  it("refuses encoded traversal and names outside the folder listing", () => {
    expect(resolveFixtureFile("/%2e%2e%2fpackage.json")).toBeNull();
    expect(resolveFixtureFile("/..%2F..%2Fsecret.html")).toBeNull();
    expect(resolveFixtureFile("/..%5Csecret.html")).toBeNull();
    expect(resolveFixtureFile("/..html")).toBeNull();
    expect(resolveFixtureFile("/%E0%A4%A.html")).toBeNull();
  });

  it("serves the seeded counter and pixel as real images, not 404s (#1169)", async () => {
    const port = await listeningPort();

    // The counter only reproduces the defect when it genuinely loads; a 404
    // takes the card's error path and hides it, so the response must be a GIF.
    const counter = await getBytes(port, `/${COUNTER_IMAGE_FILE}`);
    expect(counter.status).toBe(200);
    expect(counter.contentType).toContain("image/gif");
    expect(counter.body.subarray(0, 6).toString("latin1")).toMatch(
      /^GIF8[79]a$/,
    );

    const pixel = await getBytes(port, `/${URL_PATTERN_PIXEL_FILE}`);
    expect(pixel.status).toBe(200);
    expect(pixel.contentType).toContain("image/png");
    expect(Array.from(pixel.body.subarray(0, 8))).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
  });
});

describe("Heavy article page for the cover-fetch freeze (#1702)", () => {
  it("synthesizes a large page whose head declares an og:image", () => {
    const html = heavyArticleHtml("http://127.0.0.1:8787", 400);

    expect(html.length).toBeGreaterThanOrEqual(400 * 1024);
    const head = html.slice(0, html.indexOf("</head>"));
    expect(head).toContain(
      '<meta property="og:image" content="http://127.0.0.1:8787/og-image.png">',
    );
    // The weight is in the body, past the head, so a head-only read stays cheap.
    expect(html.indexOf("</head>")).toBeLessThan(2048);
  });

  it("recognizes only its own path and bounds the size it will build", () => {
    expect(isHeavyArticlePath(`${HEAVY_ARTICLE_PATH}?kb=100&n=1`)).toBe(true);
    expect(isHeavyArticlePath("/empty-description.html")).toBe(false);
    expect(heavyArticleSizeKb(`${HEAVY_ARTICLE_PATH}?kb=100`)).toBe(100);
    expect(heavyArticleSizeKb(HEAVY_ARTICLE_PATH)).toBe(1500);
    expect(heavyArticleSizeKb(`${HEAVY_ARTICLE_PATH}?kb=99999999`)).toBe(8192);
    expect(heavyArticleSizeKb(`${HEAVY_ARTICLE_PATH}?kb=abc`)).toBe(1500);
  });

  it("serves the page over HTTP", async () => {
    const port = await listeningPort();

    const page = await getBytes(port, `${HEAVY_ARTICLE_PATH}?kb=50&n=7`);

    expect(page.status).toBe(200);
    expect(page.contentType).toContain("text/html");
    expect(page.body.byteLength).toBeGreaterThanOrEqual(50 * 1024);
  });
});

// The podcast download scenario (#1929): the seeded podcast's audio comes from
// the fixture server instead of a public host, so a transfer can stay in flight
// while the episode plays and land mid-episode in the fixture vault.
describe("Podcast audio fixture scenario (#1929)", () => {
  const audioPath = `${PODCAST_AUDIO_PATH}?episode=5`;

  function getAudio(
    port: number,
    path: string,
    headers: Record<string, string> = {},
  ): Promise<{
    status: number;
    headers: IncomingHttpHeaders;
    body: Buffer;
    chunks: number;
  }> {
    return new Promise((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path, headers }, (res) => {
        const received: Buffer[] = [];
        res.on("data", (chunk: Buffer) => received.push(chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(received),
            chunks: received.length,
          }),
        );
      });
      req.on("error", reject);
      req.end();
    });
  }

  async function audioPort(audioBytesPerSecond?: number): Promise<number> {
    return listeningPort(
      audioBytesPerSecond === undefined ? {} : { audioBytesPerSecond },
    );
  }

  function seededPodcastItems(): FeedItem[] {
    const shard = JSON.parse(
      readFileSync(
        join(TEMPLATE_DIR, "rss-dashboard-data", "feeds", "fx-podcast.json"),
        "utf8",
      ),
    ) as { items: FeedItem[] };
    return shard.items;
  }

  it("points the seeded episodes at the fixture server's tone", () => {
    const items = seededPodcastItems();
    const audioUrl = items[0]?.audioUrl;

    expect(audioUrl).toBe(podcastAudioUrl(5));
    expect(items[0]?.enclosure).toMatchObject({
      url: audioUrl,
      type: "audio/wav",
      length: String(podcastAudioByteLength()),
    });
    // Every seeded episode streams the same tone, newest first.
    expect(items.map((item) => item.audioUrl)).toEqual(
      [5, 4, 3, 2, 1].map((episode) => podcastAudioUrl(episode)),
    );
  });

  it("serves the tone as audio a media element can open", async () => {
    const port = await audioPort(0);

    const response = await getAudio(port, audioPath);

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe("audio/wav");
    expect(response.headers["accept-ranges"]).toBe("bytes");
    expect(response.body.byteLength).toBe(podcastAudioByteLength());
    expect(response.body.subarray(0, 4).toString("ascii")).toBe("RIFF");
  });

  it("answers a byte range so the episode can be scrubbed", async () => {
    const port = await audioPort(0);

    const response = await getAudio(port, audioPath, {
      range: "bytes=100-199",
    });

    expect(response.status).toBe(206);
    expect(response.headers["content-range"]).toBe(
      `bytes 100-199/${podcastAudioByteLength()}`,
    );
    expect(response.body.byteLength).toBe(100);
  });

  it("refuses a range that starts past the end", async () => {
    const port = await audioPort(0);

    const response = await getAudio(port, audioPath, {
      range: `bytes=${podcastAudioByteLength()}-`,
    });

    expect(response.status).toBe(416);
  });

  it("trickles the transfer so it can still be running after playback starts", async () => {
    // 100 KiB/s over 50 KiB is about half a second in several writes.
    const port = await audioPort(100 * 1024);

    const response = await getAudio(port, audioPath, {
      range: "bytes=0-51199",
    });

    expect(response.status).toBe(206);
    expect(response.body.byteLength).toBe(51200);
    expect(response.chunks).toBeGreaterThan(1);
  });
});

// The fixture server keeps its own log (#1942). A manual test drive used to
// leave nothing behind once the process stopped: its stdout had to be
// transcribed by hand, which is not evidence anyone can check. `main()` now
// appends every printed line to a log file, and these tests pin the flags that
// choose it and the tee that writes it.
describe("Fixture server request log (#1942)", () => {
  it("defaults to the repository-root log and parses the log flags", () => {
    // The default path sits next to the package manifest, so the log a drive
    // leaves is the one beside the build it ran.
    expect(isAbsolute(DEFAULT_LOG_PATH)).toBe(true);
    expect(basename(DEFAULT_LOG_PATH)).toBe("fixture-server.log");
    expect(
      readFileSync(join(dirname(DEFAULT_LOG_PATH), "package.json"), "utf8"),
    ).toContain('"name": "rss-dashboard"');

    expect(parseServerArgs([])).toStrictEqual({
      port: undefined,
      host: undefined,
      logPath: DEFAULT_LOG_PATH,
    });
    expect(parseServerArgs(["--log", "fixture-server.log"]).logPath).toBe(
      DEFAULT_LOG_PATH,
    );
    expect(parseServerArgs(["--log", "drive/run 1.log"]).logPath).toBe(
      resolve("drive/run 1.log"),
    );
    expect(parseServerArgs(["--no-log"]).logPath).toBeNull();
    // The last flag wins, so either order is a deliberate choice.
    expect(
      parseServerArgs(["--log", "drive.log", "--no-log"]).logPath,
    ).toBeNull();
    expect(parseServerArgs(["--no-log", "--log", "drive.log"]).logPath).toBe(
      resolve("drive.log"),
    );
  });

  it("reads the address flags the server already takes", () => {
    expect(
      parseServerArgs(["--port", "0", "--host", "127.0.0.1"]),
    ).toMatchObject({ port: 0, host: "127.0.0.1" });
    expect(() => parseServerArgs(["--port", "eighty"])).toThrow("--port");
    expect(() => parseServerArgs(["--log"])).toThrow(SERVER_USAGE);
    expect(() => parseServerArgs(["--nonsense"])).toThrow(SERVER_USAGE);
  });

  it("prints every line and appends it to the log file", () => {
    const folder = mkdtempSync(join(tmpdir(), "fixture-server-log-"));
    const logPath = join(folder, "fixture-server.log");
    const printed: string[] = [];

    try {
      // --no-log: the line still reaches the terminal, nothing is written.
      createRequestLog(null, (line: string) => printed.push(line))(
        "GET /no-log.html -> 200",
      );
      expect(printed).toEqual(["GET /no-log.html -> 200"]);
      expect(readdirSync(folder)).toEqual([]);

      const log = createRequestLog(logPath, (line: string) =>
        printed.push(line),
      );
      log(`GET /${EMPTY_DESCRIPTION_PAGE} -> 200 (${EMPTY_DESCRIPTION_PAGE})`);
      log("  user-agent: obsidian/1.14.4");

      expect(printed).toEqual([
        "GET /no-log.html -> 200",
        `GET /${EMPTY_DESCRIPTION_PAGE} -> 200 (${EMPTY_DESCRIPTION_PAGE})`,
        "  user-agent: obsidian/1.14.4",
      ]);
      expect(readFileSync(logPath, "utf8")).toBe(
        `GET /${EMPTY_DESCRIPTION_PAGE} -> 200 (${EMPTY_DESCRIPTION_PAGE})\n` +
          "  user-agent: obsidian/1.14.4\n",
      );
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("writes the line for a served page to the injected sink", async () => {
    const lines: string[] = [];
    const port = await listeningPort({
      log: (line: string) => lines.push(line),
    });

    const page = await get(port, `/${EMPTY_DESCRIPTION_PAGE}`);

    expect(page.status).toBe(200);
    const output = lines.join("\n");
    // The request line names the path and the status, and the identity block
    // follows it: with an injected sink nothing may fall back to console.log
    // and drop out of the log.
    expect(output).toContain(
      `GET /${EMPTY_DESCRIPTION_PAGE} -> 200 (${EMPTY_DESCRIPTION_PAGE})`,
    );
    expect(output).toContain("sec-ch-ua-platform: ");
  });

  it("writes the podcast audio line, with its Range header, to the sink", async () => {
    const lines: string[] = [];
    const port = await listeningPort({
      audioBytesPerSecond: 0,
      log: (line: string) => lines.push(line),
    });

    const response = await get(port, PODCAST_AUDIO_PATH, {
      range: "bytes=0-99",
    });

    expect(response.status).toBe(206);
    const output = lines.join("\n");
    expect(output).toContain(`GET ${PODCAST_AUDIO_PATH} -> 206`);
    expect(output).toContain("range=bytes=0-99");
  });

  it("serves CORS-enabled unknown-length ranges for a large bounded-memory episode", async () => {
    const port = await listeningPort({ audioBytesPerSecond: 0 });
    const response = await get(
      port,
      `${PODCAST_AUDIO_PATH}?sizeMiB=110&unknownLength=1`,
      { range: "bytes=0-99" },
    );

    expect(response.status).toBe(206);
    expect(response.body).toHaveLength(100);
    expect(response.headers["access-control-allow-origin"]).toBe("*");
    expect(response.headers["content-length"]).toBeUndefined();
    expect(response.headers["content-range"]).toBe(
      `bytes 0-99/${110 * 1024 * 1024}`,
    );
  });

  it("streams a valid large WAV in bounded chunks without a content length", async () => {
    const port = await listeningPort({ audioBytesPerSecond: 0 });
    const response = await streamResponse(
      port,
      `${PODCAST_AUDIO_PATH}?sizeMiB=33&unknownLength=1`,
    );

    expect(response.status).toBe(200);
    expect(response.bytes).toBe(33 * 1024 * 1024);
    expect(response.maxChunkBytes).toBeLessThanOrEqual(256 * 1024);
    expect(response.header.toString("ascii", 0, 4)).toBe("RIFF");
    expect(response.header.readUInt32LE(4)).toBe(response.bytes - 8);
    expect(response.header.toString("ascii", 8, 12)).toBe("WAVE");
    expect(response.header.readUInt32LE(40)).toBe(response.bytes - 44);
  }, 30000);

  it("generates large WAV responses as bounded server chunks", () => {
    const totalBytes = 33 * 1024 * 1024;
    let bytes = 0;
    let maxChunkBytes = 0;
    let header: Buffer | undefined;

    for (const chunk of createSyntheticPodcastAudioChunks(
      0,
      totalBytes,
      totalBytes,
    )) {
      bytes += chunk.byteLength;
      maxChunkBytes = Math.max(maxChunkBytes, chunk.byteLength);
      if (!header) header = chunk.subarray(0, 44);
    }

    expect(bytes).toBe(totalBytes);
    expect(maxChunkBytes).toBe(256 * 1024);
    expect(header?.toString("ascii", 0, 4)).toBe("RIFF");
    expect(header?.readUInt32LE(4)).toBe(totalBytes - 8);
    expect(header?.toString("ascii", 8, 12)).toBe("WAVE");
    expect(header?.readUInt32LE(40)).toBe(totalBytes - 44);
  }, 30000);

  it("preserves WAV bytes for ranges starting on odd offsets", () => {
    const fullWav = podcastAudioWav(1);
    const start = 47;
    const length = 8193;
    const generatedRange = Buffer.concat(
      Array.from(
        createSyntheticPodcastAudioChunks(start, length, fullWav.byteLength),
      ),
    );

    expect(generatedRange).toEqual(fullWav.subarray(start, start + length));
  });

  it("rejects sizes too large for a valid WAV header", async () => {
    const port = await listeningPort();
    const response = await get(
      port,
      `${PODCAST_AUDIO_PATH}?sizeMiB=${MAX_SYNTHETIC_AUDIO_SIZE_MIB + 1}`,
    );

    expect(response.status).toBe(400);
    expect(response.body).toContain("sizeMiB must be an integer");
  });
});
