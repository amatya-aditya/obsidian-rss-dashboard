import type { FeedItem } from "../types/types";
import { createIconButton } from "../utils/icon-button";
import { resolveReaderMediaRoute } from "../utils/reader-article-render";
import { Platform, setIcon, setTooltip } from "obsidian";

/** Lines of text a second, so a larger text size scrolls further. */
const LINES_PER_SECOND = [
  0.25, 0.4, 0.6, 0.9, 1.3, 1.56, 1.82, 2.08, 2.34, 2.6,
];
export const DEFAULT_AUTO_SCROLL_SPEED = 3;
/** How long scrolling waits after the person last moved the article. */
const HOLD_MS = 1000;
/** A longer gap between frames is not made up for. */
const MAX_FRAME_MS = 100;
/** How often the bar is moved clear of Obsidian's floating buttons. */
const PLACE_MS = 500;
const GAP_PX = 8;
const FALLBACK_LINE_PX = 26;
/** A tap on one of these does its own thing and does not pause. */
const OWN_TAP =
  "a, button, input, select, textarea, summary, label, img, video, audio, iframe, [role='button'], .math";

export function clampAutoScrollSpeed(speed: number | undefined): number {
  if (!speed || !Number.isFinite(speed)) return DEFAULT_AUTO_SCROLL_SPEED;
  return Math.min(LINES_PER_SECOND.length, Math.max(1, Math.round(speed)));
}

export interface ReaderAutoScrollOptions {
  /** The scroll area and the article in it, or null when none is open. */
  getTarget: () => { content: HTMLElement; item: FeedItem } | null;
  getSpeed: () => number | undefined;
  setSpeed: (speed: number) => void;
}

/** Scrolls the article of one Reader by itself (#2373). */
export class ReaderAutoScroll {
  private content: HTMLElement | null = null;
  private item: FeedItem | null = null;
  private bar: HTMLElement | null = null;
  private pauseButton: HTMLButtonElement | null = null;
  private speedLabel: HTMLElement | null = null;
  private frame: number | null = null;
  private lastFrame: number | null = null;
  private placedAt = 0;
  private position = 0;
  private lastSet = 0;
  private holdUntil = 0;
  private touching = false;
  private paused = false;
  private wakeLock: WakeLockSentinel | null = null;
  private wakeLockPending = false;
  private detach: (() => void) | null = null;

  constructor(private readonly options: ReaderAutoScrollOptions) {}

  get isOn(): boolean {
    return this.bar !== null;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /** False for video and podcasts, and when no article is open. */
  get isAvailable(): boolean {
    const target = this.options.getTarget();
    return !!target && resolveReaderMediaRoute(target.item) === "article";
  }

  /** Starts or stops. Returns false when it cannot start. */
  toggle(): boolean {
    if (this.isOn) {
      this.close();
      return true;
    }
    const target = this.options.getTarget();
    if (!target || !this.isAvailable) return false;
    this.paused = false;
    this.attach(target.content, target.item);
    return true;
  }

  close(): void {
    this.detach?.();
    this.detach = null;
    this.releaseWakeLock();
    this.content = null;
    this.item = null;
  }

  /** Call after the Reader has drawn its content. */
  redrawn(): void {
    if (!this.isOn) return;
    const target = this.options.getTarget();
    if (!target || target.item !== this.item) {
      this.close();
      return;
    }
    if (target.content === this.content) return;
    this.detach?.();
    this.attach(target.content, target.item);
  }

  private attach(content: HTMLElement, item: FeedItem): void {
    const host = content.parentElement;
    const win = content.ownerDocument.defaultView;
    if (!host || !win) return;

    this.content = content;
    this.item = item;
    this.position = this.lastSet = content.scrollTop;
    this.holdUntil = 0;
    this.touching = false;
    this.lastFrame = null;
    this.placedAt = 0;
    host.addClass("rss-auto-scroll-host");
    this.createBar(host);

    const onTouchStart = () => {
      this.touching = true;
    };
    const onTouchEnd = () => {
      this.touching = false;
      this.holdUntil = win.performance.now() + HOLD_MS;
    };
    const onClick = (event: MouseEvent) => this.onTap(event);
    const onVisibility = () => this.syncWakeLock();
    const doc = content.ownerDocument;
    const passive = { passive: true };
    content.addEventListener("touchstart", onTouchStart, passive);
    content.addEventListener("touchend", onTouchEnd, passive);
    content.addEventListener("touchcancel", onTouchEnd, passive);
    content.addEventListener("click", onClick);
    doc.addEventListener("visibilitychange", onVisibility);

    this.detach = () => {
      content.removeEventListener("touchstart", onTouchStart);
      content.removeEventListener("touchend", onTouchEnd);
      content.removeEventListener("touchcancel", onTouchEnd);
      content.removeEventListener("click", onClick);
      doc.removeEventListener("visibilitychange", onVisibility);
      if (this.frame !== null) win.cancelAnimationFrame(this.frame);
      this.frame = null;
      this.bar?.remove();
      this.bar = null;
      this.pauseButton = null;
      this.speedLabel = null;
      host.removeClass("rss-auto-scroll-host");
    };

    this.syncBar();
    this.syncWakeLock();
    this.schedule(win);
  }

  private createBar(host: HTMLElement): void {
    const bar = host.createDiv({
      cls: "rss-auto-scroll-bar",
      attr: { role: "toolbar", "aria-label": "Auto-scroll" },
    });
    this.bar = bar;
    // A tablet's floating toolbar covers the bottom of the article (#2405).
    bar.toggleClass("is-top", Platform.isTablet);
    const button = (label: string, icon: string, onClick: () => void) =>
      createIconButton({
        parent: bar,
        cls: "clickable-icon",
        label,
        icon,
        onClick,
      });
    button("Scroll slower", "minus", () => this.changeSpeed(-1));
    this.speedLabel = bar.createSpan({
      cls: "rss-auto-scroll-speed",
      attr: { "aria-live": "polite" },
    });
    button("Scroll faster", "plus", () => this.changeSpeed(1));
    this.pauseButton = button("Pause", "pause", () =>
      this.setPaused(!this.paused),
    );
    button("Stop auto-scroll", "x", () => this.close());
  }

  private changeSpeed(step: number): void {
    const speed = clampAutoScrollSpeed(this.options.getSpeed());
    this.options.setSpeed(clampAutoScrollSpeed(Math.max(1, speed + step)));
    this.syncBar();
  }

  private setPaused(paused: boolean): void {
    this.paused = paused;
    this.holdUntil = 0;
    this.syncBar();
    this.syncWakeLock();
  }

  private syncBar(): void {
    this.speedLabel?.setText(
      `Speed ${clampAutoScrollSpeed(this.options.getSpeed())}`,
    );
    if (!this.pauseButton) return;
    const label = this.paused ? "Resume" : "Pause";
    setIcon(this.pauseButton, this.paused ? "play" : "pause");
    setTooltip(this.pauseButton, label);
  }

  private onTap(event: MouseEvent): void {
    const target = event.target as Element | null;
    if (event.defaultPrevented || target?.closest?.(OWN_TAP)) return;
    const selection = this.content?.ownerDocument.getSelection();
    if (selection && !selection.isCollapsed) return;
    this.setPaused(!this.paused);
  }

  private schedule(win: Window): void {
    this.frame = win.requestAnimationFrame((time) => {
      this.step(time);
      if (this.isOn) this.schedule(win);
    });
  }

  private step(time: number): void {
    const content = this.content;
    if (!content) return;
    // The view was closed or drawn over without telling us.
    if (!content.isConnected) {
      this.close();
      return;
    }
    const elapsed =
      this.lastFrame === null
        ? 0
        : Math.min(MAX_FRAME_MS, time - this.lastFrame);
    this.lastFrame = time;
    if (time - this.placedAt >= PLACE_MS) {
      this.placedAt = time;
      this.placeBar();
    }

    // Someone else moved the article: a finger, its momentum, a wheel or a key.
    if (Math.abs(content.scrollTop - this.lastSet) > 1) {
      this.position = this.lastSet = content.scrollTop;
      this.holdUntil = time + HOLD_MS;
    }
    if (this.paused || this.touching || time < this.holdUntil) return;

    // Nothing to scroll: a hidden tab, or an article that is still loading.
    const max = content.scrollHeight - content.clientHeight;
    if (content.clientHeight === 0 || max <= 0) return;

    const stopAt = Math.min(max, this.endPosition(content) ?? max);
    if (this.position >= stopAt - 1) {
      this.setPaused(true);
      return;
    }
    this.position = Math.min(
      stopAt,
      this.position + (this.pixelsPerSecond(content) * elapsed) / 1000,
    );
    content.scrollTop = this.position;
    this.lastSet = content.scrollTop;
  }

  /** Where the "Up next" card is fully in view, clear of the bar. */
  private endPosition(content: HTMLElement): number | null {
    const card = content.querySelector<HTMLElement>(
      ".rss-reader-article-navigation-button.is-next",
    );
    if (!card || !this.bar) return null;
    const area = content.getBoundingClientRect();
    const bar = this.bar.getBoundingClientRect();
    // A bar at the top still leaves its own room below the card, clear of
    // the tablet's floating toolbar.
    const covered = Platform.isTablet
      ? bar.height + GAP_PX
      : Math.max(0, area.bottom - bar.top);
    const bottom =
      card.getBoundingClientRect().bottom - area.top + content.scrollTop;
    return Math.max(0, bottom + covered + GAP_PX - content.clientHeight);
  }

  private pixelsPerSecond(content: HTMLElement): number {
    const article =
      content.querySelector(".rss-reader-article-content") ?? content;
    const style = article.ownerDocument.defaultView?.getComputedStyle(article);
    const lineHeight = Number.parseFloat(style?.lineHeight ?? "");
    const speed = clampAutoScrollSpeed(this.options.getSpeed());
    return (
      (lineHeight || FALLBACK_LINE_PX) * (LINES_PER_SECOND[speed - 1] ?? 0.6)
    );
  }

  /**
   * Keeps the bar under the article toolbar on a tablet, and above the phone's
   * floating buttons and the status bar elsewhere.
   */
  private placeBar(): void {
    const bar = this.bar;
    const host = bar?.parentElement;
    if (!bar || !host) return;
    const area = host.getBoundingClientRect();
    if (Platform.isTablet && this.content) {
      const top = this.content.getBoundingClientRect().top - area.top;
      bar.setCssProps({ "--rss-auto-scroll-top": `${top + GAP_PX}px` });
      return;
    }
    const own = bar.getBoundingClientRect();
    let covered = 0;
    bar.ownerDocument
      .querySelectorAll(".mobile-navbar, .status-bar")
      .forEach((other) => {
        const rect = other.getBoundingClientRect();
        if (rect.height === 0) return;
        if (rect.right <= own.left || rect.left >= own.right) return;
        covered = Math.max(covered, area.bottom - rect.top);
      });
    bar.setCssProps({ "--rss-auto-scroll-bottom": `${covered + GAP_PX}px` });
  }

  /** Keeps the screen on while the article scrolls, where the device allows. */
  private syncWakeLock(): void {
    const doc = this.content?.ownerDocument;
    const wanted = !!doc && !this.paused && doc.visibilityState !== "hidden";
    if (!wanted) {
      this.releaseWakeLock();
      return;
    }
    const wakeLock = doc.defaultView?.navigator.wakeLock;
    if (!wakeLock || this.wakeLockPending) return;
    if (this.wakeLock && !this.wakeLock.released) return;
    this.wakeLockPending = true;
    void wakeLock
      .request("screen")
      .then((lock) => {
        this.wakeLockPending = false;
        // Stopped or paused while the request was on its way.
        if (!this.content || this.paused) void lock.release();
        else this.wakeLock = lock;
      })
      .catch(() => {
        // Refused, for example on low battery. Scrolling still works.
        this.wakeLockPending = false;
      });
  }

  private releaseWakeLock(): void {
    void this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
  }
}
