---
type: how-to
since: 2.2.0
verified: 9bb49ab4
covers:
  - src/services/highlight-service.ts
  - src/settings/tabs/highlights-settings-sections.ts
  - src/utils/highlight-match-counts.ts
---

# Highlight words

Mark words and phrases with a color so that they stand out in article lists and in the reader. Highlights never hide an article.

## Add a word

1. Open **Settings → RSS Dashboard → Highlights**.
2. Turn on **Enable word highlighting**. It is off by default.
3. Under **Add new word**, type a **Word or phrase**.
4. Set the options:
   - **Whole word only** is off by default, so `art` also marks part of `start`.
   - **Case sensitive** is off by default, so `apple` also marks `Apple`.
   - **Highlight color** starts as yellow.
5. Select **Add word**.

The app refuses a word that is already in the list with the same case. `Apple` and `apple` can both be in the list.

<!-- screenshot: highlights-settings | The Highlights settings page with two words in different colors and the Add new word form | desktop, dark theme -->

> **Screenshot placeholder:** The Highlights settings page with two words in different colors and the Add new word form.

## Change a word

Each word in the list has its own controls:

- The color box changes the color.
- The toggle turns the word on or off without deleting it.
- **Partial** or **Whole word** shows the current mode. Select it to change the mode.
- **Case: off** or **Case: on** shows whether case matters. Select it to change this.
- The pencil edits the text, and the trash can deletes the word after you confirm.

## Choose where highlights appear

Under **Highlight locations**, all three options are on by default:

| Option                     | Where it applies                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Highlight in titles**    | Article titles in every article list, and the title in the reader tab. The title in the inline article view is not highlighted |
| **Highlight in summaries** | The preview text in card view and feed view. **Show summary** must be on in **Settings → RSS Dashboard → Display**             |
| **Highlight in content**   | The article text in the reader. Code is not highlighted                                                                        |

To turn all highlights on or off from the dashboard, select **Filters**, then **Show highlights**, then **Apply**. This is the same setting as **Enable word highlighting**.

## Know how matches work

- **Plain text only.** Highlights do not support regular expressions or wildcards.
- **Whole words.** A word ends at any character that is not a letter from `A` to `Z`, a digit or an underscore. Accented and non-Latin letters count as the end of a word, so **Whole word only** can still mark part of a word in those languages.
- **Phrases.** In the reader, a phrase is not marked if part of it has different formatting, such as bold or a link.
- **Overlaps.** Each piece of text gets one color. The match that starts first wins. If two matches start at the same place, the longer one wins. If they are also equally long, the word that is higher in the list wins.

For example, with `machine learning` and `learning models` in the list, the text "machine learning models" shows only `machine learning` marked.

## Read the counts

When highlighting is on, the status bar under the dashboard title shows the total number of matches. Select the arrow at the start of the bar to see each word that has matches and a number, such as `climate 12`. This is the number of articles in the current list that contain the word, not the number of times it occurs.

The count includes the article body when **Highlight in content** is on, so it can be higher than the number of highlights you see in the list. It also searches the hidden HTML code of the body, so a word such as `table` or `image` can have a count that is too high.

## Related pages

- [Filter articles by keyword](Filter-articles-by-keyword.md)
- [How rules are applied](../concepts/How-rules-are-applied.md)
- [Read and save articles](../get-started/Read-and-save-articles.md)
