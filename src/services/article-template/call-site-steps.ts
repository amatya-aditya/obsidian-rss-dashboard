/**
 * Each template chain's steps, in the order it applied them before the
 * registry existed (#673). The chains still differ: aligning the web viewer
 * (#831) ends the difference.
 */
import type { TemplateStep, VariableStep } from "./render-template";
import type { TemplateVariableName } from "./template-variables";

function fill(
  name: TemplateVariableName,
  options: Omit<VariableStep, "kind" | "name"> = {},
): VariableStep {
  return { kind: "variable", name, ...options };
}

function fillYaml(
  name: TemplateVariableName,
  options: Omit<VariableStep, "kind" | "name" | "yamlEscape"> = {},
): VariableStep {
  return fill(name, { ...options, yamlEscape: true });
}

/** A note-template variable step: quoted frontmatter values are escaped (#2117). */
function fillNote(
  name: TemplateVariableName,
  options: Omit<
    VariableStep,
    "kind" | "name" | "yamlEscape" | "yamlEscapeQuoted"
  > = {},
): VariableStep {
  return fill(name, { ...options, yamlEscapeQuoted: true });
}

const DATE_FORMAT: TemplateStep = { kind: "dateFormat" };
const NOTE_DATE_FORMAT: TemplateStep = {
  kind: "dateFormat",
  yamlEscapeQuoted: true,
};
const NOTE_CONTENT: TemplateStep = {
  kind: "content",
  yamlEscapeQuoted: true,
};

/** The web viewer's `{{source}}` and `{{feedTitle}}` for a page with no feed (#266). */
const WEB_VIEWER_SOURCE = "Web viewer";

/** `ArticleSaver`'s dates in its frontmatter and filename templates. */
const ARTICLE_SAVER_DATES: readonly TemplateStep[] = [
  fill("date"),
  fill("dateShort"),
  fill("isoDate"),
  fill("isoDateTime"),
  fill("firstSeen"),
  fill("firstSeenISO"),
  fill("saveDate"),
  fill("saveTime12"),
  fill("saveTime24"),
  DATE_FORMAT,
];

/** `ArticleSaver`'s note template. */
export const ARTICLE_SAVER_NOTE_STEPS: readonly TemplateStep[] = [
  fillNote("date"),
  fillNote("dateShort"),
  fillNote("isoDate"),
  fillNote("isoDateTime"),
  fillNote("firstSeen"),
  fillNote("firstSeenISO"),
  fillNote("saveDate"),
  fillNote("saveTime12"),
  fillNote("saveTime24"),
  NOTE_DATE_FORMAT,
  fillNote("title"),
  fillNote("link"),
  fillNote("audioUrl"),
  fillNote("author"),
  fillNote("source"),
  fillNote("feedTitle"),
  fillNote("folder"),
  fillNote("folderPath"),
  fillNote("feedUrl"),
  fillNote("contentSource"),
  fillNote("summary"),
  fillNote("description"),
  fillNote("excerpt"),
  fillNote("language"),
  NOTE_CONTENT,
  fillNote("tags"),
  fillNote("guid"),
  fillNote("image"),
];

/** `ArticleSaver`'s frontmatter template, including the summary fix already on dev (#674). */
export const ARTICLE_SAVER_FRONTMATTER_STEPS: readonly TemplateStep[] = [
  ...ARTICLE_SAVER_DATES,
  fillYaml("title"),
  fill("tags"),
  fillYaml("source"),
  fillYaml("link"),
  fillYaml("audioUrl"),
  fillYaml("author"),
  fillYaml("feedTitle"),
  fillYaml("folder"),
  fillYaml("folderPath"),
  fillYaml("feedUrl"),
  fillYaml("contentSource"),
  fillYaml("summary"),
  fillYaml("description"),
  fillYaml("excerpt"),
  fillYaml("language"),
  fillYaml("guid"),
  fillYaml("image"),
];

/** Filename patterns use saved-note values except for article body content. */
export const ARTICLE_FILENAME_STEPS: readonly TemplateStep[] = [
  ...ARTICLE_SAVER_DATES,
  fill("title"),
  fill("link"),
  fill("audioUrl"),
  fill("author"),
  fill("source"),
  fill("feedTitle"),
  fill("folder"),
  fill("folderPath"),
  fill("feedUrl"),
  fill("summary"),
  fill("tags"),
  fill("guid"),
  fill("image"),
];

/**
 * The web viewer's note template. `{{date}}` is the save date. Every
 * placeholder is filled (#932).
 */
export const WEB_VIEWER_NOTE_STEPS: readonly TemplateStep[] = [
  fillNote("title"),
  fillNote("date", { value: "saveDateLong" }),
  fillNote("dateShort"),
  fillNote("isoDate"),
  fillNote("isoDateTime"),
  fillNote("firstSeen"),
  fillNote("firstSeenISO"),
  NOTE_DATE_FORMAT,
  fillNote("saveDate"),
  fillNote("saveTime12"),
  fillNote("saveTime24"),
  fillNote("link"),
  fillNote("audioUrl"),
  fillNote("author"),
  fillNote("source", { defaultValue: WEB_VIEWER_SOURCE }),
  fillNote("feedTitle", { defaultValue: WEB_VIEWER_SOURCE }),
  fillNote("folder"),
  fillNote("folderPath"),
  fillNote("feedUrl"),
  fillNote("contentSource"),
  fillNote("guid"),
  fillNote("tags"),
  fillNote("summary"),
  fillNote("description"),
  fillNote("excerpt"),
  fillNote("language"),
  NOTE_CONTENT,
  fillNote("image"),
];

/** The web viewer's frontmatter template. Every placeholder is filled (#932). */
export const WEB_VIEWER_FRONTMATTER_STEPS: readonly TemplateStep[] = [
  fillYaml("title"),
  fill("date"),
  fill("dateShort"),
  fill("isoDate"),
  fill("isoDateTime"),
  fill("firstSeen"),
  fill("firstSeenISO"),
  DATE_FORMAT,
  fill("saveDate"),
  fill("saveTime12"),
  fill("saveTime24"),
  fill("tags"),
  fillYaml("audioUrl"),
  fillYaml("source", { defaultValue: WEB_VIEWER_SOURCE }),
  fillYaml("link"),
  fillYaml("author"),
  fillYaml("feedTitle", { defaultValue: WEB_VIEWER_SOURCE }),
  fillYaml("folder"),
  fillYaml("folderPath"),
  fillYaml("feedUrl"),
  fillYaml("contentSource"),
  fillYaml("summary"),
  fillYaml("description"),
  fillYaml("excerpt"),
  fillYaml("language"),
  fillYaml("guid"),
  fillYaml("image"),
];
