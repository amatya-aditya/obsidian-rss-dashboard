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

interface PlainScan extends QuoteScan {
  readonly atValueStart: boolean;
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

const YAML_VALUE_INDICATORS = new Set([":", "[", "{", ",", "?"]);

function startsYamlValueAfter(
  ch: string,
  text: string,
  index: number,
  atValueStart: boolean,
): boolean {
  if (YAML_VALUE_INDICATORS.has(ch)) return true;
  return ch === "-" && atValueStart && /\s/.test(text.charAt(index + 1));
}

function scanPlainYamlChar(
  text: string,
  index: number,
  limit: number,
  start: number,
  atValueStart: boolean,
): PlainScan {
  const ch = text.charAt(index);
  if (ch === "\r" || ch === "\n") {
    return { context: "plain", atValueStart: true, index: index + 1 };
  }
  if (isInlineSpace(ch)) {
    return { context: "plain", atValueStart, index: index + 1 };
  }
  if (startsYamlComment(text, index, start)) {
    const newline = text.indexOf("\n", index);
    return {
      context: "plain",
      atValueStart: true,
      index: newline === -1 || newline >= limit ? limit : newline + 1,
    };
  }
  if (startsYamlValueAfter(ch, text, index, atValueStart)) {
    return { context: "plain", atValueStart: true, index: index + 1 };
  }
  if (atValueStart && (ch === '"' || ch === "'")) {
    return {
      context: ch === '"' ? "double" : "single",
      atValueStart,
      index: index + 1,
    };
  }
  return { context: "plain", atValueStart: false, index: index + 1 };
}

function scanYamlQuoteContext(
  text: string,
  start: number,
  limit: number,
): YamlQuoteContext {
  let context: YamlQuoteContext = "plain";
  let atValueStart = true;
  let i = start;
  while (i < limit) {
    if (context === "double") {
      const next = scanDoubleQuoted(text, i, limit);
      context = next.context;
      if (context === "plain") atValueStart = false;
      i = next.index;
      continue;
    }
    if (context === "single") {
      const next = scanSingleQuoted(text, i, limit);
      context = next.context;
      if (context === "plain") atValueStart = false;
      i = next.index;
      continue;
    }
    const next = scanPlainYamlChar(text, i, limit, start, atValueStart);
    context = next.context;
    atValueStart = next.atValueStart;
    i = next.index;
  }
  return context;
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
