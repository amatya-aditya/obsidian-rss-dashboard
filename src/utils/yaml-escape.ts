/**
 * Escaping helper for values substituted into the saved-note frontmatter
 * template.
 *
 * Those values (article title, author, link, feed title) usually originate from
 * third-party feeds and are interpolated inside double-quoted YAML scalars. An
 * unescaped `"` ends the scalar early, and an unescaped `\` or line break can
 * do the same or change what the value means, so a crafted feed can break the
 * frontmatter or inject extra keys into it. A character outside YAML's
 * printable set makes the whole frontmatter unparseable.
 */

const NAMED_ESCAPES: Record<number, string> = {
  0x85: "\\N",
  0x2028: "\\L",
  0x2029: "\\P",
};

function hex(code: number, digits: number): string {
  return code.toString(16).toUpperCase().padStart(digits, "0");
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * Escape a value for use inside a double-quoted YAML scalar.
 *
 * Replacements, in order:
 * - `\` becomes `\\`, then `"` becomes `\"`.
 * - Line breaks (`\r\n`, `\r`, `\n`) become `\n`, so a multi-line value stays
 *   on one line instead of ending the scalar.
 * - C0 control characters other than tab and the line breaks (U+0000–U+0008,
 *   U+000B, U+000C, U+000E–U+001F) and DEL (U+007F) become `\xNN`.
 * - Next line (U+0085) becomes `\N`, line separator (U+2028) `\L`, and
 *   paragraph separator (U+2029) `\P`.
 * - U+FEFF, U+FFFE, U+FFFF, and unpaired surrogates become `\uNNNN`.
 *
 * Tab, valid surrogate pairs, and every other character pass through. Leading
 * and trailing spaces are preserved by a double-quoted scalar as written, so
 * they need no escaping.
 */
export function escapeYamlDoubleQuoted(unsafe: string): string {
  const escaped = unsafe
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r\n|\r|\n/g, "\\n");

  let result = "";
  for (let i = 0; i < escaped.length; i++) {
    const code = escaped.charCodeAt(i);

    if ((code < 0x20 && code !== 0x09) || code === 0x7f) {
      result += `\\x${hex(code, 2)}`;
    } else if (code in NAMED_ESCAPES) {
      result += NAMED_ESCAPES[code];
    } else if (
      isHighSurrogate(code) &&
      isLowSurrogate(escaped.charCodeAt(i + 1))
    ) {
      result += escaped.slice(i, i + 2);
      i++;
    } else if (
      code === 0xfeff ||
      code === 0xfffe ||
      code === 0xffff ||
      isHighSurrogate(code) ||
      isLowSurrogate(code)
    ) {
      result += `\\u${hex(code, 4)}`;
    } else {
      result += escaped[i];
    }
  }
  return result;
}

function isInlineSpace(ch: string): boolean {
  return ch === " " || ch === "\t";
}

type YamlQuoteContext = "plain" | "double" | "single";

interface QuoteScan {
  readonly context: YamlQuoteContext;
  readonly index: number;
}

interface ScanState {
  context: YamlQuoteContext;
  atValueStart: boolean;
  flowDepth: number;
  continuationIndent: number | null;
  lineIndent: number;
  /** Column of the first key after a `- `, until its colon makes it the indent. */
  itemKeyIndent: number | null;
  atLineStart: boolean;
}

function scanDoubleQuoted(
  text: string,
  index: number,
  limit: number,
): QuoteScan {
  for (let i = index; i < limit; i++) {
    const ch = text.charAt(i);
    if (ch === "\\") i++;
    else if (ch === '"') return { context: "plain", index: i + 1 };
  }
  return { context: "double", index: limit };
}

function scanSingleQuoted(
  text: string,
  index: number,
  limit: number,
): QuoteScan {
  for (let i = index; i < limit; i++) {
    if (text.charAt(i) !== "'") continue;
    if (text.charAt(i + 1) === "'") i++;
    else return { context: "plain", index: i + 1 };
  }
  return { context: "single", index: limit };
}

function startsYamlComment(
  text: string,
  index: number,
  start: number,
): boolean {
  if (text.charAt(index) !== "#") return false;
  if (index === start) return true;
  return /\s/.test(text.charAt(index - 1));
}

function isWhitespaceOrEnd(text: string, index: number): boolean {
  const next = text.charAt(index + 1);
  return next === "" || isInlineSpace(next) || next === "\r" || next === "\n";
}

function skipLineContent(text: string, index: number, limit: number): number {
  const newline = text.indexOf("\n", index);
  return newline === -1 || newline >= limit ? limit : newline;
}

function consumeNewline(text: string, index: number, limit: number): number {
  if (text.charAt(index) === "\r" && text.charAt(index + 1) === "\n") {
    return Math.min(index + 2, limit);
  }
  return index + 1;
}

function skipYamlToken(text: string, index: number, limit: number): number {
  let i = index + 1;
  while (i < limit) {
    const ch = text.charAt(i);
    if (isInlineSpace(ch) || ch === "\r" || ch === "\n") break;
    i++;
  }
  return i;
}

function startPlainScalar(state: ScanState): void {
  if (state.flowDepth === 0) {
    state.continuationIndent = state.lineIndent;
  }
  state.atValueStart = false;
}

function scanTemplatePlaceholder(
  text: string,
  index: number,
  limit: number,
  state: ScanState,
): number {
  startPlainScalar(state);
  const close = text.indexOf("}}", index + 2);
  if (close === -1 || close + 2 > limit) return index + 1;
  return close + 2;
}

function scanFlowStructure(
  text: string,
  index: number,
  state: ScanState,
): number | null {
  if (state.flowDepth === 0) return null;
  const ch = text.charAt(index);
  if (ch === ",") {
    state.atValueStart = true;
    state.continuationIndent = null;
    return index + 1;
  }
  if (ch === "]" || ch === "}") {
    state.flowDepth -= 1;
    state.atValueStart = false;
    state.continuationIndent = null;
    return index + 1;
  }
  return null;
}

function scanPlainColon(
  text: string,
  index: number,
  state: ScanState,
): number | null {
  if (text.charAt(index) !== ":") return null;
  if (state.flowDepth === 0 && !isWhitespaceOrEnd(text, index)) return null;
  if (state.flowDepth === 0 && state.itemKeyIndent !== null) {
    state.lineIndent = state.itemKeyIndent;
    state.itemKeyIndent = null;
  }
  state.continuationIndent = null;
  state.atValueStart = true;
  return index + 1;
}

function scanValueStart(
  text: string,
  index: number,
  limit: number,
  state: ScanState,
): number {
  const ch = text.charAt(index);
  if (ch === '"' || ch === "'") {
    state.context = ch === '"' ? "double" : "single";
    return index + 1;
  }
  if (ch === "!" || ch === "&") {
    return skipYamlToken(text, index, limit);
  }
  if (ch === "*") {
    state.atValueStart = false;
    return skipYamlToken(text, index, limit);
  }
  if (ch === "[" || ch === "{") {
    state.flowDepth += 1;
    state.continuationIndent = null;
    return index + 1;
  }
  if ((ch === "-" || ch === "?") && isWhitespaceOrEnd(text, index)) {
    state.continuationIndent = null;
    let key = index + 1;
    while (isInlineSpace(text.charAt(key))) key++;
    state.itemKeyIndent = key - (text.lastIndexOf("\n", index) + 1);
    return index + 1;
  }
  startPlainScalar(state);
  return index + 1;
}

function scanPlainYamlChar(
  text: string,
  index: number,
  limit: number,
  start: number,
  state: ScanState,
): number {
  const ch = text.charAt(index);
  if (isInlineSpace(ch)) return index + 1;
  if (startsYamlComment(text, index, start)) {
    return skipLineContent(text, index, limit);
  }
  if (ch === "{" && text.charAt(index + 1) === "{") {
    return scanTemplatePlaceholder(text, index, limit, state);
  }
  const flow = scanFlowStructure(text, index, state);
  if (flow !== null) return flow;
  if (state.atValueStart) {
    return scanValueStart(text, index, limit, state);
  }
  const colon = scanPlainColon(text, index, state);
  return colon ?? index + 1;
}

function scanLinePrefix(
  text: string,
  index: number,
  limit: number,
  state: ScanState,
): number {
  let i = index;
  let indent = 0;
  while (i < limit) {
    const ch = text.charAt(i);
    if (ch === " " || ch === "\t") {
      indent++;
      i++;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      state.lineIndent = 0;
      state.atLineStart = true;
      return consumeNewline(text, i, limit);
    }
    break;
  }
  if (i >= limit) return limit;
  state.lineIndent = indent;
  state.itemKeyIndent = null;
  state.atLineStart = false;
  if (state.continuationIndent !== null && indent > state.continuationIndent) {
    return skipLineContent(text, i, limit);
  }
  state.continuationIndent = null;
  // Outside a flow collection, a line that continues no scalar starts an entry.
  if (state.flowDepth === 0) state.atValueStart = true;
  return i;
}

function scanYamlQuoteContext(
  text: string,
  start: number,
  limit: number,
): YamlQuoteContext {
  const state: ScanState = {
    context: "plain",
    atValueStart: true,
    flowDepth: 0,
    continuationIndent: null,
    lineIndent: 0,
    itemKeyIndent: null,
    atLineStart: true,
  };
  let i = start;
  while (i < limit) {
    if (state.context !== "plain") {
      const next =
        state.context === "double"
          ? scanDoubleQuoted(text, i, limit)
          : scanSingleQuoted(text, i, limit);
      state.context = next.context;
      if (state.context === "plain") state.atValueStart = false;
      i = next.index;
      continue;
    }
    if (state.atLineStart) {
      i = scanLinePrefix(text, i, limit, state);
      continue;
    }
    const ch = text.charAt(i);
    if (ch === "\r" || ch === "\n") {
      state.atLineStart = true;
      state.lineIndent = 0;
      i = consumeNewline(text, i, limit);
      continue;
    }
    i = scanPlainYamlChar(text, i, limit, start, state);
  }
  return state.context;
}

/**
 * Whether `offset` lies inside a double-quoted YAML scalar within
 * `text[start, end)` — a template's leading frontmatter content.
 *
 * The scan understands escaped quotes and backslashes, single-quoted scalars,
 * YAML comments outside a scalar, and CRLF or LF line endings. Positions
 * outside the range, or in unquoted/plain or single-quoted scalars, are false.
 */
export function isInsideYamlDoubleQuotedScalar(
  text: string,
  offset: number,
  start: number,
  end: number,
): boolean {
  if (offset < start || offset >= end) return false;
  const limit = Math.min(offset, end);
  return scanYamlQuoteContext(text, start, limit) === "double";
}
