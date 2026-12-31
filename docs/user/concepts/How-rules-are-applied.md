---
type: concept
since: 2.2.0
verified: 9bb49ab4
covers:
  - src/components/keyword-filter-editor.ts
  - src/components/keyword-filter-rule-row.ts
  - src/services/article-filters.ts
  - src/services/highlight-service.ts
  - src/services/keyword-auto-read-service.ts
  - src/services/keyword-filter-service.ts
---

# How rules are applied

This page explains how RSS Dashboard decides whether a keyword rule shows or hides an article, and exactly which text each rule reads.

## Order of evaluation

RSS Dashboard checks each article in this order:

1. If **Bypass keyword rules** is on, the article is shown. Nothing else is checked.
2. The global rules from **Settings → RSS Dashboard → Rules** are checked, unless the feed has **Override global rules** on.
3. The rules of the feed are checked.

The article must pass every step that applies. A feed rule can therefore only narrow the result. A feed **Include** rule does not bring back an article that a global rule hides. To do that, turn on **Override global rules** for the feed.

Inside each set of rules:

1. If there are **Include** rules, the article must match them. With **All include rules**, it must match all of them. With **Any include rule**, it must match at least one. If it does not, it is hidden.
2. If the article matches any **Exclude** rule, it is hidden. Exclude always wins, also when an include rule matches.
3. Otherwise, the article is shown. A set with only exclude rules shows everything that they do not match.

This choice applies to include rules only. One matching exclude rule is always enough. The order of the rules in the list does not matter. Global rules and each feed have their own **Show articles that match** choice, and both start as **All include rules**.

## Worked example

Global rules, with **Show articles that match** set to **Any include rule**:

| Rule | Type    | Match mode | Keyword   | Field |
| ---- | ------- | ---------- | --------- | ----- |
| 1    | Include | Partial    | `climate` | Title |
| 2    | Include | Partial    | `energy`  | Title |
| 3    | Exclude | Exact      | `ad`      | Title |

The feed has one rule of its own, and **Override global rules** is off:

| Rule | Type    | Match mode | Keyword     | Field |
| ---- | ------- | ---------- | ----------- | ----- |
| 4    | Exclude | Partial    | `/opinion/` | URL   |

| Article title                 | URL contains | Result | Why                                                              |
| ----------------------------- | ------------ | ------ | ---------------------------------------------------------------- |
| Climate report published      | `/news/`     | Shown  | Matches rule 1. Case does not matter.                            |
| Bioenergy and climate targets | `/news/`     | Shown  | Matches rules 1 and 2. **Partial** finds `energy` inside a word. |
| Energy broadband deals        | `/news/`     | Shown  | Matches rule 2. **Exact** does not find `ad` inside `broadband`. |
| Football results              | `/news/`     | Hidden | Matches no include rule.                                         |
| Energy bills: read our ad     | `/news/`     | Hidden | Matches rule 2, but also rule 3. Exclude wins.                   |
| Climate policy is failing     | `/opinion/`  | Hidden | Passes the global rules, then the feed rule 4 hides it.          |

Two changes to the same example:

- **Show articles that match** set to **All include rules**: only "Bioenergy and climate targets" is shown, because it is the only title with both words.
- **Override global rules** turned on for the feed: only rule 4 applies. "Football results" and "Energy bills: read our ad" are shown, and "Climate policy is failing" stays hidden.

## Partial and exact matching

Both modes ignore case. Spaces before and after the keyword are removed. A phrase must match as you typed it, with the same spaces and punctuation.

**Partial** finds the keyword anywhere, so `ad` matches `read` and `broadband`.

**Exact** finds the keyword only when the character on each side is not a letter from `A` to `Z`, a digit or an underscore. This has limits:

| Keyword (exact) | Text       | Match | Why                                                                          |
| --------------- | ---------- | ----- | ---------------------------------------------------------------------------- |
| `covid`         | `covid-19` | Yes   | A hyphen ends a word.                                                        |
| `covid`         | `covid19`  | No    | A digit does not end a word.                                                 |
| `C++`           | `C++ tips` | Yes   | Symbols in the keyword are plain text.                                       |
| `sum`           | `résumé`   | Yes   | Accented letters count as the end of a word.                                 |
| `кот`           | `который`  | Yes   | Letters outside `A` to `Z` do not count, so **Exact** acts like **Partial**. |

> [!WARNING]
> In languages that use accents or another alphabet, **Exact** can match inside longer words.

Keyword rules do not support regular expressions or wildcards. Text such as `/climate|energy/i` is matched as those exact characters. Regular expressions work only in the article search and the sidebar search.

## What each field matches

A rule matches when the keyword is in at least one selected field. A phrase must be complete inside one field.

| Field       | Text it reads                                                                                                |
| ----------- | ------------------------------------------------------------------------------------------------------------ |
| **Title**   | The article title.                                                                                           |
| **Preview** | The start of the text that the feed supplies for cards and the feed view. The next section gives the length. |
| **Content** | The full article body from the feed. If the feed sends no body, the feed's description of the article.       |
| **URL**     | The article link. _Added in 2.3.0._                                                                          |

The author, the feed name, the folder and the tags are never matched.

> [!NOTE]
> **Content** reads the body as the feed sends it, with its HTML code, link addresses and image addresses. A short keyword such as `table` can match code that you do not see. A phrase that is partly bold or linked may not match, and `AT&T` may not match because HTML writes it as `AT&amp;T`. Use a longer keyword, or use **Title** and **Preview**.

### Preview text and its length

**Preview** reads plain text without HTML code, and only the start of it:

- When the feed sends a separate description as well as the body, the rule reads that description, up to 420 characters. The description must be at least 40 characters long, differ from the title and not repeat the start of the body.
- In all other cases, the rule reads the first 220 characters of the body, or of the description when there is no body.

A keyword after the cut does not match. Select **Content** too if you want to search the whole text.

The rule matches this text also when **Show summary** is off. After you open an article, its card can show a description that comes from the web page. Rules ignore that description, so opening an article does not change the result of a **Preview** rule.

## Rules that are ignored

These rules have no effect, and the app does not warn you:

- A rule that is not **Enabled**.
- A rule with an empty keyword, or a keyword of spaces only.
- A rule with none of **Title**, **Preview**, **Content** or **URL** selected.

An ignored include rule does not count for **AND**. If every rule in a set is ignored, the set shows everything. So a feed with **Override global rules** on and no working rules shows all its articles.

All rules are ignored while **Bypass keyword rules** is on.

## What rules do not change

- Rules do not delete articles, and do not stop them from being downloaded. When you remove a rule, its articles come back if they are still stored.
- Hidden articles still count in the sidebar's unread badges, and still count toward the feed's article limit.
- Rules run before the status and tag filters, and apply in every article list, including saved and starred articles.
- The status bar counts an article under the first set of rules that hides it. An article that a global rule hides is not counted for the feed. When several rules of that set match an article, the total counts it once and each of those rules counts it.

## When a rule marks articles as read

_Added in 2.9.0._

An **Exclude** rule can also mark the articles it hides as read. This happens only when the exclude rule itself hides the article. If the article already failed the include rules in the same set, or the global rules hid it before the feed rules ran, that exclude rule does not mark it. While **Bypass keyword rules** is on, nothing is marked.

Each rule marks an article only once, so a later change back to unread is kept. The check runs when RSS Dashboard starts, after you change a rule, and after a refresh. **Update feed** in a feed's menu does not run the check, so those articles are marked at the next one. **Only future items** covers articles that RSS Dashboard first saw after you turned the option on.

## Related pages

- [Filter articles by keyword](../how-to/Filter-articles-by-keyword.md)
- [Give a feed its own rules](../how-to/Give-a-feed-its-own-rules.md)
- [How retention works](How-retention-works.md)
