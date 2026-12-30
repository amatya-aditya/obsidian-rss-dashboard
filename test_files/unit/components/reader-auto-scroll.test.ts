/**
 * @vitest-environment jsdom
 */
import { Platform } from "obsidian";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReaderAutoScroll } from "../../../src/components/reader-auto-scroll";
import type { FeedItem } from "../../../src/types/types";

const article = { title: "A", mediaType: "article" } as FeedItem;

let frames: FrameRequestCallback[] = [];
let now = 0;

/** Runs animation frames until `ms` more have passed. */
function advance(ms: number): void {
  const until = now + ms;
  while (now < until) {
    now += 50;
    const due = frames;
    frames = [];
    due.forEach((frame) => frame(now));
  }
}

function setup(item: FeedItem = article) {
  const host = document.body.createDiv();
  const content = host.createDiv();
  const text = content.createEl("p", { text: "Words" });
  const link = content.createEl("a", { text: "Link", href: "#" });
  Object.defineProperty(content, "clientHeight", { value: 500 });
  Object.defineProperty(content, "scrollHeight", { value: 2000 });
  let speed: number | undefined;
  let target: { content: HTMLElement; item: FeedItem } | null = {
    content,
    item,
  };
  const scroll = new ReaderAutoScroll({
    getTarget: () => target,
    getSpeed: () => speed,
    setSpeed: (next) => {
      speed = next;
    },
  });
  const press = (name: string) =>
    host.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`)!.click();
  return {
    host,
    content,
    text,
    link,
    scroll,
    press,
    getSpeed: () => speed,
    open: (next: FeedItem) => {
      target = { content, item: next };
    },
  };
}

beforeEach(() => {
  frames = [];
  now = 0;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) =>
    frames.push(frame),
  );
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {
    frames = [];
  });
  vi.spyOn(window.performance, "now").mockImplementation(() => now);
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.empty();
  Platform.isTablet = false;
});

describe("Reader auto-scroll", () => {
  it("scrolls the article and takes its bar away when stopped", () => {
    const { host, content, scroll } = setup();

    expect(scroll.toggle()).toBe(true);
    advance(2000);
    expect(content.scrollTop).toBeGreaterThan(20);

    scroll.toggle();
    const stopped = content.scrollTop;
    advance(1000);
    expect(content.scrollTop).toBe(stopped);
    expect(host.querySelector(".rss-auto-scroll-bar")).toBeNull();
  });

  it.each([
    { device: "tablet", isTablet: true, atTop: true },
    { device: "phone or desktop", isTablet: false, atTop: false },
  ])("puts its bar at the top only on a tablet: $device", (row) => {
    Platform.isTablet = row.isTablet;
    const { host, scroll } = setup();

    scroll.toggle();
    advance(500);

    const bar = host.querySelector(".rss-auto-scroll-bar")!;
    expect(bar.classList.contains("is-top")).toBe(row.atTop);
  });

  it("is not offered for a video", () => {
    const { scroll } = setup({
      mediaType: "video",
      videoId: "abc",
      videoUrl: "v.mp4",
    } as FeedItem);

    expect(scroll.isAvailable).toBe(false);
    expect(scroll.toggle()).toBe(false);
  });

  it("changes speed within ten steps and remembers it", () => {
    const { scroll, press, getSpeed } = setup();
    scroll.toggle();

    press("Scroll faster");
    expect(getSpeed()).toBe(4);
    press("Scroll faster");
    press("Scroll faster");
    for (let i = 0; i < 8; i++) press("Scroll faster");
    expect(getSpeed()).toBe(10);
    for (let i = 0; i < 12; i++) press("Scroll slower");
    expect(getSpeed()).toBe(1);
  });

  it("pauses and resumes on a tap on the text, but not on a link", () => {
    const { content, text, link, scroll } = setup();
    scroll.toggle();

    link.click();
    expect(scroll.isPaused).toBe(false);

    text.click();
    advance(1000);
    expect(content.scrollTop).toBe(0);

    text.click();
    advance(1000);
    expect(content.scrollTop).toBeGreaterThan(0);
  });

  it("waits after the person scrolls, then goes on from there", () => {
    const { content, scroll } = setup();
    scroll.toggle();
    advance(500);

    content.scrollTop = 800;
    advance(900);
    expect(content.scrollTop).toBe(800);

    advance(1000);
    expect(content.scrollTop).toBeGreaterThan(800);
    expect(content.scrollTop).toBeLessThan(900);
  });

  it("holds while a finger is on the article", () => {
    const { content, scroll } = setup();
    scroll.toggle();

    content.dispatchEvent(new Event("touchstart"));
    advance(3000);
    expect(content.scrollTop).toBe(0);

    content.dispatchEvent(new Event("touchend"));
    advance(2000);
    expect(content.scrollTop).toBeGreaterThan(0);
  });

  it("pauses at the end of the article", () => {
    const { content, scroll } = setup();
    scroll.toggle();
    content.scrollTop = 1499;
    advance(3000);

    expect(scroll.isPaused).toBe(true);
    expect(content.scrollTop).toBeLessThanOrEqual(1500);
  });

  it("keeps going when the same article is redrawn, and stops for another", () => {
    const { scroll, open } = setup();
    scroll.toggle();

    scroll.redrawn();
    expect(scroll.isOn).toBe(true);

    open({ ...article, title: "B" });
    scroll.redrawn();
    expect(scroll.isOn).toBe(false);
  });
});
