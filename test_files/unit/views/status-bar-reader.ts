/**
 * Reads the dashboard status bar the way a person does: it opens Detailed, reads
 * the lines, and goes back to the mode it found.
 */
export interface StatusBarReading {
  /** Such as "Showing 3 | Filtered out 1 | Total 4", or "" with no bar. */
  counts: string;
  /** What the keyword rules hide, as hiddenByRules() writes it. */
  rules: string;
  /** Hover text of the keyword rules line. */
  rulesTooltip: string | null;
  /** Every line's text, by item. */
  lines: Record<string, string>;
}

const BAR = ".rss-dashboard-status-bar";

export function statusToggle(root: ParentNode): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>('[data-status-key="toggle"]');
}

export function readStatusBar(root: ParentNode): StatusBarReading {
  const wasSimple = root.querySelector(`${BAR}.is-simple`) !== null;
  if (wasSimple) statusToggle(root)?.click();

  const lines: Record<string, string> = {};
  for (const line of Array.from(
    root.querySelectorAll(".rss-dashboard-status-line"),
  )) {
    const id = /\bis-([a-z]+)/.exec(line.className)?.[1] ?? "";
    lines[id] = Array.from(
      line.querySelectorAll(".rss-dashboard-status-text > span"),
      (part) => part.textContent,
    ).join(" - ");
  }
  const rulesTooltip =
    root
      .querySelector(
        ".rss-dashboard-status-line.is-rules .rss-dashboard-status-text",
      )
      ?.getAttribute("aria-label") ?? null;
  if (wasSimple) statusToggle(root)?.click();

  const [, shown, total] =
    /^(\d+)(?: of (\d+))? articles?/.exec(lines.articles ?? "") ?? [];
  return {
    counts:
      shown === undefined
        ? ""
        : countsText(Number(shown), Number(total ?? shown)),
    rules: lines.rules ?? "",
    rulesTooltip,
    lines,
  };
}

export function countsText(shown: number, total: number): string {
  return `Showing ${shown} | Filtered out ${total - shown} | Total ${total}`;
}

/** The keyword rules line for these counts. No line shows when nothing is hidden. */
export function hiddenByRules(
  global: number,
  feed: number,
  rules: number,
): string {
  return global + feed === 0
    ? ""
    : `${global + feed} hidden by ${rules} ${rules === 1 ? "rule" : "rules"} - ${global} by global rules, ${feed} by feed rules`;
}
