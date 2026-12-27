/** Keeps a text on one line, and out of the way of links and formatting. */
function escapeText(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\[\]*_`~=<>|#^$%]/g, "\\$&");
}

/** A Markdown link, or the escaped title when there is no web address. */
export function webLink(title: string, address: string): string {
  const text = escapeText(title);
  if (!text || !/^https?:\/\//i.test(address)) return text;
  const target = address.replace(
    /[\s<>()]/g,
    (character) => `%${character.charCodeAt(0).toString(16).padStart(2, "0")}`,
  );
  return `[${text}](${target})`;
}
