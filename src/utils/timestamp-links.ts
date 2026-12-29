/**
 * Clickable times in show notes (#2326).
 *
 * Replaces each `m:ss` or `h:mm:ss` in the rendered notes with a button. It
 * works on the text nodes after sanitizing, so nothing here parses HTML.
 */

/** Times are found first and then checked, because older iOS has no lookbehind. */
const TIME = /(\d{1,3}):([0-5]\d)(?::([0-5]\d))?/g;
/** Part of a longer number, a ratio, a path or an ISO date. */
const JOINED_BEFORE = /[\w:./]$/;
const JOINED_AFTER = /^(?:[\w:/]|\.\d)/;
/** A time of day, such as "10:30 am". */
const CLOCK_AFTER = /^\s*[ap]\.?m\b/i;

const SKIPPED_PARENTS = "a, button, code, pre";

export interface TimestampLink {
  start: number;
  button: HTMLButtonElement;
}

function secondsOf(match: RegExpMatchArray): number {
  const parts = [match[1], match[2], match[3]]
    .filter((part) => part !== undefined)
    .map(Number);
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function timesIn(
  text: string,
): { index: number; text: string; start: number }[] {
  return [...text.matchAll(TIME)]
    .filter((match) => {
      const after = text.slice(match.index + match[0].length);
      return (
        !JOINED_BEFORE.test(text.slice(0, match.index)) &&
        !JOINED_AFTER.test(after) &&
        !CLOCK_AFTER.test(after)
      );
    })
    .map((match) => ({
      index: match.index,
      text: match[0],
      start: secondsOf(match),
    }));
}

function textNodesOf(root: HTMLElement): Text[] {
  const walker = root.doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!node.parentElement?.closest(SKIPPED_PARENTS)) nodes.push(node);
  }
  return nodes;
}

/** Turns the times in `root` into buttons that call `onSeek`. */
export function linkTimestamps(
  root: HTMLElement,
  onSeek: (seconds: number) => void,
): TimestampLink[] {
  const links: TimestampLink[] = [];
  for (const node of textNodesOf(root)) {
    const text = node.data;
    const times = timesIn(text);
    if (times.length === 0) continue;

    const fragment = createFragment();
    let end = 0;
    for (const time of times) {
      const { start } = time;
      fragment.appendText(text.slice(end, time.index));
      const button = fragment.createEl("button", {
        cls: "podcast-time-link",
        text: time.text,
        attr: { type: "button", "aria-label": `Go to ${time.text}` },
      });
      button.addEventListener("click", () => onSeek(start));
      links.push({ start, button });
      end = time.index + time.text.length;
    }
    fragment.appendText(text.slice(end));
    node.replaceWith(fragment);
  }
  return links;
}

/** Turns the links at or past the end of the audio back into text. */
export function unlinkTimestampsFrom(
  links: readonly TimestampLink[],
  duration: number,
): void {
  for (const { start, button } of links) {
    if (start >= duration) button.replaceWith(button.textContent ?? "");
  }
}
