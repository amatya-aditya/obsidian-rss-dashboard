import {
  escapeYamlDoubleQuoted,
  isInsideYamlDoubleQuotedScalar,
} from "../../utils/yaml-escape";
import { formatMoment, type ArticleTemplateValues } from "./template-values";
import {
  leadingFrontmatterRange,
  TEMPLATE_VARIABLES,
  type LeadingFrontmatterRange,
  type TemplateVariableName,
} from "./template-variables";

/** A step whose substitutions escape when they land in quoted frontmatter. */
interface QuotedYamlStep {
  /**
   * Escapes a substitution only where it lands inside a double-quoted YAML
   * scalar in the template's leading frontmatter block (#2117).
   */
  readonly yamlEscapeQuoted?: boolean;
}

/** Fills one registry variable. */
export interface VariableStep extends QuotedYamlStep {
  readonly kind: "variable";
  readonly name: TemplateVariableName;
  /** Fills the variable with another value than its own. */
  readonly value?: "saveDateLong";
  /** The call site's value when the item's is empty (#266). */
  readonly defaultValue?: string;
  /** Escapes the value for a double-quoted YAML scalar (#286). */
  readonly yamlEscape?: boolean;
}

/**
 * One substitution. A call site lists its steps in the order it applies them,
 * which shows in the note: a value holding a placeholder is filled by a later
 * step, but not by an earlier one.
 */
export type TemplateStep =
  | VariableStep
  /** Fills `{{date:FORMAT}}` placeholders from the article date. */
  | (QuotedYamlStep & { readonly kind: "dateFormat" })
  /** Fills `{{content}}`, which the caller transforms itself. */
  | (QuotedYamlStep & { readonly kind: "content" });

/** Fills a saved-note template by applying `steps` in order. */
export function renderArticleTemplate(
  template: string,
  steps: readonly TemplateStep[],
  values: ArticleTemplateValues,
  content = "",
): string {
  return steps.reduce(
    (text, step) => applyStep(text, step, values, content),
    template,
  );
}

function applyStep(
  text: string,
  step: TemplateStep,
  values: ArticleTemplateValues,
  content: string,
): string {
  switch (step.kind) {
    case "variable":
      return fillVariable(text, step, values);
    case "dateFormat": {
      const range = quotedRange(text, step);
      return text.replace(
        /{{date:(.+?)}}/g,
        (_match: string, format: string, offset: number) => {
          const formatted = formatMoment(values.articleDate, format);
          return range
            ? escapeIfInQuotedScalar(text, offset, range, formatted)
            : formatted;
        },
      );
    }
    case "content": {
      // Use a replacer function for {{content}} so that special replacement
      // patterns in JS regex (like $$, $&, $`) are not interpreted — without
      // this, display math delimiters like $$x^2$$ would be collapsed to $x^2$.
      const range = quotedRange(text, step);
      return text.replace(/{{content}}/g, (_match: string, offset: number) =>
        range ? escapeIfInQuotedScalar(text, offset, range, content) : content,
      );
    }
  }
}

function quotedRange(
  text: string,
  step: TemplateStep,
): LeadingFrontmatterRange | null {
  return step.yamlEscapeQuoted ? leadingFrontmatterRange(text) : null;
}

function escapeIfInQuotedScalar(
  text: string,
  offset: number,
  range: LeadingFrontmatterRange,
  value: string,
): string {
  return isInsideYamlDoubleQuotedScalar(text, offset, range.start, range.end)
    ? escapeYamlDoubleQuoted(value)
    : value;
}

function fillVariable(
  text: string,
  step: VariableStep,
  values: ArticleTemplateValues,
): string {
  const variable = TEMPLATE_VARIABLES[step.name];
  // Leave a value unread when its placeholder is absent: some values cost a parse.
  if (text.search(variable.placeholder) === -1) return text;
  let value = values[step.value ?? step.name];
  if (step.defaultValue !== undefined && !value) value = step.defaultValue;
  if (step.yamlEscape) value = escapeYamlDoubleQuoted(value);

  if (variable.omitIfEmpty && value === "") {
    return text
      .split("\n")
      .filter((line) => line.search(variable.placeholder) === -1)
      .join("\n");
  }

  const range =
    step.yamlEscape || !step.yamlEscapeQuoted
      ? null
      : leadingFrontmatterRange(text);
  // Keep literal dollar sequences, matching the #672 fix already on dev.
  return text.replace(variable.placeholder, (_match: string, offset: number) =>
    range ? escapeIfInQuotedScalar(text, offset, range, value) : value,
  );
}
