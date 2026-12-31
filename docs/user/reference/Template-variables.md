---
type: reference
since: 1.0.0
verified: 9bb49ab4
covers:
  - src/modals/custom-save-modal.ts
  - src/modals/web-viewer-save-modal.ts
  - src/services/article-saver.ts
  - src/services/article-template/
  - src/services/web-viewer-integration.ts
  - src/utils/save-version.ts
  - src/utils/saved-template-utils.ts
---

# Template variables

This page lists every placeholder you can use in a saved-note template and in a filename pattern, what each one becomes, and how RSS Dashboard chooses the template.

## Rules for all variables

- Write the name exactly as shown. Names are case-sensitive and have no spaces inside the braces. `{{Title}}` and `{{ title }}` stay in the note as text.
- You can use a variable any number of times.
- A variable with no value becomes empty text. The exceptions are `{{language}}` and `{{contentSource}}`: when they have no value, the whole line is left out.
- Dates and times are in your device's time zone, except `{{isoDate}}` and `{{isoDateTime}}`, which are in UTC.

## Article dates

The article date is the publish date. If the feed gives none, it is the date the article was first seen, but only when **Use first-seen date for undated items** is on. Otherwise it is the time of the save.

<!-- generated: Article dates -->

| Variable          | Becomes                                                                                            | Example                    |
| ----------------- | -------------------------------------------------------------------------------------------------- | -------------------------- |
| `{{date}}`        | The article date in the long format of your device's language                                      | `March 4, 2026`            |
| `{{dateShort}}`   | The article date as `YYYY-MM-DD`. Added in 2.2.0.                                                  | `2026-03-04`               |
| `{{date:FORMAT}}` | The article date in a [Moment.js format](https://momentjs.com/docs/#/displaying/). Added in 2.2.0. | See the next table         |
| `{{isoDate}}`     | The article date and time as a full ISO 8601 timestamp                                             | `2026-03-04T12:00:00.000Z` |
| `{{isoDateTime}}` | The same value as `{{isoDate}}`                                                                    | `2026-03-04T12:00:00.000Z` |

<!-- end generated -->

Format letters are case-sensitive: `MM` is the month and `mm` is the minutes.

| You write                   | You get            |
| --------------------------- | ------------------ |
| `{{date:YYYY/MM/DD}}`       | `2026/03/04`       |
| `{{date:D MMMM YYYY}}`      | `4 March 2026`     |
| `{{date:YYYY-MM-DD HH:mm}}` | `2026-03-04 12:00` |

## First-seen dates

These give the date when this vault first recorded the article. They do not depend on **Use first-seen date for undated items**. If no first-seen date is recorded, they use the article date.

<!-- generated: First-seen dates -->

| Variable           | Becomes                                                                           |
| ------------------ | --------------------------------------------------------------------------------- |
| `{{firstSeen}}`    | The first-seen date in the long format of your device's language. Added in 2.7.0. |
| `{{firstSeenISO}}` | The first-seen date as `YYYY-MM-DD`. Added in 2.8.0.                              |

<!-- end generated -->

## Save date and time

_Added in 2.7.0._

<!-- generated: Save date and time -->

| Variable         | Becomes                              | Example      |
| ---------------- | ------------------------------------ | ------------ |
| `{{saveDate}}`   | The date of the save as `YYYY-MM-DD` | `2026-03-05` |
| `{{saveTime12}}` | The time of the save, 12-hour clock  | `02:45 PM`   |
| `{{saveTime24}}` | The time of the save, 24-hour clock  | `14:45`      |

<!-- end generated -->

## Article and feed details

<!-- generated: Article and feed details -->

| Variable         | Becomes                                                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `{{title}}`      | The article title                                                                                                                                                        |
| `{{author}}`     | The author. Several authors are joined with a comma and a space.                                                                                                         |
| `{{feedTitle}}`  | The feed's title                                                                                                                                                         |
| `{{source}}`     | The same value as `{{feedTitle}}`                                                                                                                                        |
| `{{folder}}`     | The name of the sidebar folder that holds the feed, for example `Programming`. It is empty if the feed is in no folder. Added in 2.9.1.                                  |
| `{{folderPath}}` | The full path of that folder in the sidebar, for example `Technology/Programming`. It is empty if the feed is in no folder. Added in 2.9.1.                              |
| `{{guid}}`       | The identifier the feed gives the article                                                                                                                                |
| `{{tags}}`       | The article's tag names, joined with a comma and a space. It includes `Saved` when **Add saved tag** is on. For a list property, write `tags: [{{tags}}]`.               |
| `{{language}}`   | The language code, such as `en-US`: from the article page if it was fetched, otherwise from the feed. The line is left out when the language is unknown. Added in 2.8.0. |

<!-- end generated -->

## Content

<!-- generated: Content -->

| Variable            | Becomes                                                                                                                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{{summary}}`       | The first 220 characters of the feed's text, without formatting. `...` follows if the text was cut.                                                                                                   |
| `{{description}}`   | The article page's own description, if the page was fetched. Otherwise the feed's description, unless it is unsuitable, for example because it only repeats the title or the article. Added in 2.8.0. |
| `{{excerpt}}`       | A short preview. It has a value only when there is no `{{description}}`. Added in 2.8.0.                                                                                                              |
| `{{content}}`       | The article text as Markdown, in the version this save writes. See [Which text the content variable holds](#which-text-the-content-variable-holds).                                                   |
| `{{contentSource}}` | `RSS content` or `Fetched content`: the version that was written, which is not always the one you asked for. Added in 2.8.0.                                                                          |

<!-- end generated -->

### Which text the content variable holds

The **Save version** of the template decides it. If the template has none, the **Default save version** setting decides. New installations use **Fetched content**.

- **RSS content** is the feed's article text. If that is missing, it is the feed's description, and then its summary.
- **Fetched content** is the text of the article page. If the page cannot be fetched, the note gets the RSS content. It starts with the line "RSS feed content shown because the full article could not be fetched."
- A video article always gets the RSS content.

## Links and media

<!-- generated: Links and media -->

| Variable       | Becomes                                                                                                                                |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `{{link}}`     | The article's web address                                                                                                              |
| `{{feedUrl}}`  | The address of the feed itself. For a private feed, it can contain your personal key. Added in 2.9.1.                                  |
| `{{audioUrl}}` | The publisher's audio address. It is empty if the article has no audio, and it is never the path of a downloaded file. Added in 2.8.0. |
| `{{image}}`    | The address of the article's cover image. Added in 2.4.0.                                                                              |

<!-- end generated -->

`{{image}}` is only an address. To show the picture, write `![]({{image}})`.

By default, the note shows the article's main image above the content. If you place `{{image}}` in the note's text, that image is not added, and the first copy of it is removed from `{{content}}`, so the picture appears once. `{{image}}` in the note's properties does not have this effect.

## Which template is used

RSS Dashboard uses the first one that exists:

1. The template you choose in the save window, for that save only.
2. The feed's **Template**.
3. The saved template marked **Global default**.
4. The text in **Default article template**.
5. If that text is empty, a minimal note: the title, the content and a link to the source.

If a feed's template no longer exists, the next one in the list is used.

The folder follows its own order: the folder in the save window, the template's **Custom folder**, the **Save path** setting, and then the vault root. The default **Save path** is `RSS articles`.

[Save articles with a custom template](../how-to/Save-articles-with-a-custom-template.md) says when properties are added for you.

## Filename patterns

_Added in 2.8.0._

A saved template can have a **Filename pattern**. The `.md` extension is added for you.

### Variables in a filename pattern

| Variables                                                                                                                                                                                                                                                                                                                                                          | In a file name                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| `{{title}}`, `{{author}}`, `{{feedTitle}}`, `{{source}}`, `{{folder}}`, `{{folderPath}}`, `{{feedUrl}}`, `{{tags}}`, `{{guid}}`, `{{summary}}`, `{{link}}`, `{{audioUrl}}`, `{{image}}`, `{{date}}`, `{{dateShort}}`, `{{date:FORMAT}}`, `{{isoDate}}`, `{{isoDateTime}}`, `{{firstSeen}}`, `{{firstSeenISO}}`, `{{saveDate}}`, `{{saveTime12}}`, `{{saveTime24}}` | Filled in                                              |
| `{{content}}`                                                                                                                                                                                                                                                                                                                                                      | Removed                                                |
| `{{description}}`, `{{excerpt}}`, `{{language}}`, `{{contentSource}}`                                                                                                                                                                                                                                                                                              | Not filled in. The placeholder stays in the file name. |

### Rules for the result

1. These characters are removed: `/ \ : * ? " < > | # [ ] ^`. A pattern therefore cannot create folders, and `{{date:YYYY/MM/DD}}` becomes `20260304`. Use `{{date:YYYY-MM-DD}}`.
2. Several spaces become one. Spaces at the start, and spaces and periods at the end, are removed.
3. The name is cut to 245 characters, or fewer if it needs more than 252 bytes. Letters outside basic Latin use more than one byte.
4. If nothing is left, or the name is one that Windows reserves, such as `CON`, the article title is used. If the title gives nothing either, the name is `Untitled Article`.
5. If a note with that name exists in the folder, a number is added: `My article 2.md`, then `My article 3.md`.

A new pattern applies to notes you save from then on. Notes you already saved keep their name and folder.

## Notes saved from the web viewer

The **Save with template** button in the web viewer uses the same variables, with these differences:

- `{{date}}` is the date of the save in the note's text.
- `{{source}}` and `{{feedTitle}}` are `Web viewer`.
- `{{folder}}`, `{{folderPath}}` and `{{feedUrl}}` are empty.
- `{{contentSource}}` is always `Fetched content`.
- **Include frontmatter** adds the plugin's own properties even if the template already starts with `---`. Turn it off for such a template.

The button does not appear in Obsidian's own Web viewer. It needs a separate community plugin. See [issue 831](https://github.com/amatya-aditya/obsidian-rss-dashboard/issues/831).

## Related pages

- [Save articles with a custom template](../how-to/Save-articles-with-a-custom-template.md)
- [How retention works](../concepts/How-retention-works.md)
- [Tags](../concepts/Tags.md)
- [Read and save articles](../get-started/Read-and-save-articles.md)
