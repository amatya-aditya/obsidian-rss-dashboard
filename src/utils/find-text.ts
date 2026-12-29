/** Where a character of the searchable text comes from. */
interface TextPosition {
  node: Text;
  start: number;
  end: number;
}

/** The searchable text of an element, with the origin of every character. */
export interface TextIndex {
  text: string;
  positions: (TextPosition | null)[];
}

// A character no query can hold, so a match never runs from one block of text
// into the next.
const BLOCK_BREAK = "\u0000";
const SKIPPED =
  'script, style, noscript, template, button, select, textarea, iframe, audio, video, [hidden], [aria-hidden="true"], [role="status"]';
const INVISIBLE_CHARACTERS = /[\u00ad\u200b-\u200d\u2060\ufeff]/;
const LATIN = /\p{Script=Latin}/u;
const PLAIN_QUOTES: Readonly<Record<string, string>> = {
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
};

/**
 * One character as it is compared: lower case, Latin letters without accents
 * and quotation marks straight, as in a browser's search.
 */
function foldCharacter(character: string): string {
  if (INVISIBLE_CHARACTERS.test(character)) return "";
  const plain = LATIN.test(character)
    ? character.normalize("NFD").replace(/\p{M}/gu, "")
    : (PLAIN_QUOTES[character] ?? character);
  return plain.toLowerCase();
}

/** Prepares what the person typed for `findText`. */
export function foldQuery(query: string): string {
  return Array.from(query, foldCharacter).join("").replace(/\s+/g, " ");
}

function appendTextNode(index: string[], positions: TextIndex["positions"]) {
  return (node: Text): void => {
    let offset = 0;
    for (const character of node.data) {
      const start = offset;
      offset += character.length;
      const position = { node, start, end: offset };
      if (/\s/.test(character)) {
        // The page shows a run of white space as one space.
        if (index[index.length - 1] === " ") continue;
        index.push(" ");
        positions.push(position);
        continue;
      }
      for (const unit of foldCharacter(character).split("")) {
        index.push(unit);
        positions.push(position);
      }
    }
  };
}

/** Collects the text of `root` that is on screen. */
export function indexText(root: HTMLElement): TextIndex {
  const characters: string[] = [];
  const positions: TextIndex["positions"] = [];
  const append = appendTextNode(characters, positions);
  const win = root.ownerDocument.defaultView;

  const breakBlock = (): void => {
    if (characters[characters.length - 1] === BLOCK_BREAK) return;
    characters.push(BLOCK_BREAK);
    positions.push(null);
  };

  const visit = (parent: Node): void => {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === child.TEXT_NODE) {
        append(child as Text);
        continue;
      }
      if (child.nodeType !== child.ELEMENT_NODE) continue;
      const element = child as HTMLElement;
      if (element.matches(SKIPPED)) continue;
      const display = win?.getComputedStyle(element).display ?? "block";
      if (display === "none") continue;
      const isInline =
        element.tagName !== "BR" &&
        (display === "contents" || display.startsWith("inline"));
      if (!isInline) breakBlock();
      visit(element);
      if (!isInline) breakBlock();
    }
  };
  visit(root);

  return { text: characters.join(""), positions };
}

/** Finds every place `query` occurs, in reading order. */
export function findText(index: TextIndex, query: string): Range[] {
  const needle = foldQuery(query);
  if (!needle.trim()) return [];

  const ranges: Range[] = [];
  let at = index.text.indexOf(needle);
  while (at !== -1) {
    const first = index.positions[at];
    const last = index.positions[at + needle.length - 1];
    if (first && last) {
      const range = first.node.ownerDocument.createRange();
      range.setStart(first.node, first.start);
      range.setEnd(last.node, last.end);
      ranges.push(range);
    }
    at = index.text.indexOf(needle, at + needle.length);
  }
  return ranges;
}
