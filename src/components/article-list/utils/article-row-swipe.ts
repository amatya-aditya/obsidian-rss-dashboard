import { Platform, setIcon } from "obsidian";
import type { DisplaySettings, FeedItem } from "../../../types/types";
import { prefersReducedMotion } from "../../../utils/motion-preference";
import { setCssProps } from "../../../utils/platform-utils";
import { SWIPE_ROW_CLASS } from "../../../utils/swipe-gesture";

/** Letting go at or past this distance runs the action. */
export const ROW_SWIPE_ACTION_PX = 72;
/** Travel before a touch counts as a swipe instead of a tap or a scroll. */
const START_PX = 10;
/** Past this distance the row follows the finger at a quarter of the speed. */
const FREE_TRAVEL_PX = 120;
/** A swipe must start within 30 degrees of horizontal. */
const MAX_ANGLE_TANGENT = Math.tan((30 * Math.PI) / 180);
const SLIDE_BACK_MS = 200;

export type RowSwipeAction = "read" | "star";

interface RowSwipeBase<Action extends string> {
  /** Slides with the finger. The colored panel fills the space it leaves. */
  slidingEl: HTMLElement;
  /** True while something else owns the touch, such as an open row menu. */
  isBlocked: () => boolean;
  /** True where a touch at this position starts a panel swipe instead. */
  isPanelSwipeStart?: (x: number) => boolean;
  onAction: (action: Action) => void;
}

export interface RowSwipeOptions extends RowSwipeBase<RowSwipeAction> {
  article: FeedItem;
}

interface SwipeActionLook {
  icon: string;
  label: string;
  undoes: boolean;
}

export interface AnyRowSwipeOptions<
  Action extends string,
> extends RowSwipeBase<Action> {
  /** The action of each direction. A row does not move toward a missing one. */
  right?: Action;
  left?: Action;
  describe: (action: Action) => SwipeActionLook;
}

/** Row swipes exist on phones and tablets only, for the chosen lists (#2292). */
export function areArticleRowSwipesEnabled(
  display: Pick<DisplaySettings, "articleRowSwipes" | "listDensity">,
): boolean {
  if (!Platform.isMobile) return false;
  if (display.articleRowSwipes === "all") return true;
  return (
    display.articleRowSwipes === "compact" && display.listDensity === "compact"
  );
}

interface ActiveSwipe {
  pointerId: number;
  startX: number;
  startY: number;
  dx: number;
  panelEl: HTMLElement | null;
  trackEl: HTMLElement | null;
}

function describeAction(
  action: RowSwipeAction,
  article: FeedItem,
): SwipeActionLook {
  if (action === "read") {
    return article.read
      ? { icon: "circle", label: "Unread", undoes: true }
      : { icon: "check-circle", label: "Read", undoes: false };
  }
  return article.starred
    ? { icon: "star-off", label: "Unstar", undoes: true }
    : { icon: "star", label: "Star", undoes: false };
}

function createSwipePanel(
  rowEl: HTMLElement,
  action: string,
  { icon, label, undoes }: SwipeActionLook,
): { panelEl: HTMLElement; trackEl: HTMLElement } {
  // The menu and the shortcuts offer the same actions, so screen readers skip it.
  const panelEl = rowEl.createDiv({
    cls: `rss-dashboard-row-swipe-panel is-${action}`,
    attr: { "aria-hidden": "true" },
  });
  panelEl.toggleClass("is-undo", undoes);
  const trackEl = panelEl.createDiv("rss-dashboard-row-swipe-track");
  const labelEl = trackEl.createDiv("rss-dashboard-row-swipe-label");
  setIcon(labelEl.createSpan("rss-dashboard-row-swipe-icon"), icon);
  labelEl.createSpan({ text: label });
  return { panelEl, trackEl };
}

/**
 * Shows `shown` pixels of the panel. The panel slides in from its side while its
 * track slides back, so the label stays put. Only transforms change, which the
 * browser can draw without a new layout for each finger move.
 */
function revealPanel(active: ActiveSwipe, shown: number): void {
  if (!active.panelEl || !active.trackEl) return;
  const side = active.dx > 0 ? 1 : -1;
  const offset = `${-side * 100}% + ${side * shown}px`;
  setCssProps(active.panelEl, { transform: `translateX(calc(${offset}))` });
  setCssProps(active.trackEl, {
    transform: `translateX(calc(-1 * (${offset})))`,
  });
}

/** Lets a touch drag `rowEl` right to toggle read and left to toggle the star. */
export function attachArticleRowSwipe(
  rowEl: HTMLElement,
  options: RowSwipeOptions,
): void {
  const { article, ...shared } = options;
  attachRowSwipe(rowEl, {
    ...shared,
    right: "read",
    left: "star",
    describe: (action) => describeAction(action, article),
  });
}

/** Lets a touch drag `rowEl` sideways to run the action of that direction. */
export function attachRowSwipe<Action extends string>(
  rowEl: HTMLElement,
  options: AnyRowSwipeOptions<Action>,
): void {
  const { slidingEl, isBlocked, isPanelSwipeStart, onAction, describe } =
    options;
  const actionToward = (dx: number): Action | undefined =>
    dx > 0 ? options.right : options.left;
  let swipe: ActiveSwipe | null = null;
  let settling = false;
  let suppressClick = false;

  rowEl.addClass(SWIPE_ROW_CLASS);
  // Obsidian's own swipe handler skips touches that begin inside this marker.
  rowEl.dataset.ignoreSwipe = "true";

  const slideTo = (active: ActiveSwipe, wantedDx: number): void => {
    const dx = actionToward(wantedDx) ? wantedDx : 0;
    active.dx = dx;
    const distance = Math.abs(dx);
    const shown =
      Math.min(distance, FREE_TRAVEL_PX) +
      Math.max(0, distance - FREE_TRAVEL_PX) / 4;
    const action = actionToward(dx);
    if (action && !active.panelEl?.hasClass(`is-${action}`)) {
      active.panelEl?.remove();
      Object.assign(active, createSwipePanel(rowEl, action, describe(action)));
    }
    active.panelEl?.toggleClass("is-armed", distance >= ROW_SWIPE_ACTION_PX);
    revealPanel(active, shown);
    setCssProps(slidingEl, {
      transform: `translateX(${dx > 0 ? shown : -shown}px)`,
    });
  };

  const settle = (active: ActiveSwipe, action?: Action): void => {
    const finish = (): void => {
      settling = false;
      active.panelEl?.remove();
      slidingEl.style.removeProperty("transform");
      rowEl.removeClass(
        "rss-dashboard-row-swiping",
        "rss-dashboard-row-swipe-settling",
      );
      // A refresh can replace the row while it slides back; the action stands.
      if (action) onAction(action);
    };
    if (prefersReducedMotion(rowEl.win)) {
      finish();
      return;
    }
    settling = true;
    rowEl.addClass("rss-dashboard-row-swipe-settling");
    setCssProps(slidingEl, { transform: "translateX(0)" });
    revealPanel(active, 0);
    window.setTimeout(finish, SLIDE_BACK_MS);
  };

  rowEl.addEventListener("pointerdown", (event) => {
    suppressClick = false;
    if (event.isPrimary === false) return;
    swipe = null;
    if (event.pointerType === "mouse" || settling) return;
    if (rowEl.closest(".rss-dashboard-selecting-articles")) return;
    if (isPanelSwipeStart?.(event.clientX)) return;
    swipe = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      dx: 0,
      panelEl: null,
      trackEl: null,
    };
  });

  rowEl.addEventListener("pointermove", (event) => {
    if (!swipe || event.pointerId !== swipe.pointerId) return;
    const dx = event.clientX - swipe.startX;
    if (!swipe.panelEl) {
      if (isBlocked()) {
        swipe = null;
        return;
      }
      const absX = Math.abs(dx);
      const absY = Math.abs(event.clientY - swipe.startY);
      if (absY >= START_PX && absY > absX) {
        swipe = null;
        return;
      }
      if (absX < START_PX || absY > absX * MAX_ANGLE_TANGENT) return;
      if (!actionToward(dx)) {
        swipe = null;
        return;
      }
      suppressClick = true;
      rowEl.addClass("rss-dashboard-row-swiping");
    }
    slideTo(swipe, dx);
  });

  const end = (event: PointerEvent): void => {
    if (!swipe || event.pointerId !== swipe.pointerId) return;
    const active = swipe;
    swipe = null;
    if (!active.panelEl) return;
    const acts =
      event.type === "pointerup" && Math.abs(active.dx) >= ROW_SWIPE_ACTION_PX;
    settle(active, acts ? actionToward(active.dx) : undefined);
  };
  rowEl.addEventListener("pointerup", end);
  rowEl.addEventListener("pointercancel", end);

  rowEl.addEventListener(
    "click",
    (event) => {
      if (!suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );
}
