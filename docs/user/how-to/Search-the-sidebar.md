---
type: how-to
since: 2.2.0
verified: 9bb49ab4
covers:
  - src/components/sidebar-search-breakdown.ts
  - src/components/sidebar-search-options.ts
  - src/services/sidebar-search-service.ts
  - src/utils/search-query.ts
---

# Search the sidebar

Find a feed, a folder or a tag in the dashboard sidebar. Sidebar search does not look inside articles. To find an article, see [Find an article by title](#find-an-article-by-title).

## Search for a feed, folder or tag

1. Open the dashboard. If the sidebar is hidden, select **Toggle sidebar**. On a phone or tablet, the sidebar opens as a drawer.
2. In the sidebar toolbar, select **Search** (the magnifier). The **Search sidebar** field opens above the feed list.
3. Type at least three characters. The list changes as you type.
4. To clear the text, select **Clear search** (✕) in the field. All feeds return, and folders and tags open or close as they were before.
5. To close search, select **Search** again. Your text is kept, so the same results come back when you open search again.

<!-- screenshot: sidebar-search-results | The sidebar with a search for a word that matches a tag, a folder and several feeds | desktop, dark theme -->

> **Screenshot placeholder:** The sidebar with a search for a word that matches a tag, a folder and several feeds.

## Narrow a search

_Added in 2.9.0._

Start the query with a qualifier to search one kind of thing. A query with a qualifier starts at one character. Upper and lower case do not matter, except in regular expressions.

| Query              | What it finds                                                                        |
| ------------------ | ------------------------------------------------------------------------------------ |
| `Saved`            | Feeds, folders and tags together                                                     |
| `feed:News`        | Feeds, by title and by the path of the folder they are in                            |
| `folder:Tech`      | Folders, by name and path, with all the feeds inside them                            |
| `tag:Saved`        | Tags, and the feeds that have at least one article with a matching tag               |
| `tag:#Saved`       | The same as `tag:Saved`. The `#` is optional                                         |
| `/^Science$/i`     | Every feed title, folder and tag that is exactly `Science`, in upper or lower case   |
| `tag:/^science$/i` | Tags that are exactly `science`, in upper or lower case, and the feeds that use them |
| `url:.co.uk`       | Feeds, by their feed address. Added in 3.0.0                                         |

`feeds:`, `folders:`, `path:` and `tags:` also work. `path:` is the same as `folder:`. Use one qualifier, at the start. The search treats a second qualifier, or an unknown one such as `title:`, as ordinary text.

A plain search also shows a feed when only its folder matches, or when one of its articles has a matching tag.

## How matching works

- **Feeds and folders** match any part of the name or path. When you type several words, every word must appear. For example, `daily news` finds a feed called "Daily technology news", and also a feed called "Daily cooking" in a `News` folder.
- **Tags** match from the start of the name. `Sav` finds `Saved`, but `ave` does not.
- Only `url:` has a wildcard: `*` stands for any characters, so `url:*.co.uk` works. Elsewhere, `Save*` looks for an asterisk.
- **Addresses** match any part of the feed address, not of the website it belongs to. `url:.co.uk` finds `https://example.co.uk/news/rss.xml`. _Added in 3.0.0._
- `#Saved` without `tag:` does not find the tag `Saved`.
- An empty field, a qualifier with nothing after it, and `tag:#` do not change the sidebar.

### Regular expressions

_Added in 2.9.0._

Write a JavaScript regular expression between slashes, such as `/^Science$/i`. You can put a qualifier in front of it.

- It is case-sensitive unless you add `i`. The flags `m`, `s` and `u` also work.
- It checks each feed title, folder name, folder path and tag name separately. For tags it can match any part of the name.
- It starts at three characters between the slashes, or at one after a qualifier. The limit is 256.
- Without the closing slash, the text is an ordinary search.
- If the pattern is invalid, or takes longer than 250 milliseconds, an error appears below the field. The last complete results stay.

## Check what a search does

_Added in 3.0.0._

Select **Search settings** (the sliders icon) beside the field to show or hide three things:

- While the field is empty, a reminder of the queries you can use.
- While you type, how the plugin reads your query: ordinary text or a regular expression, and its qualifier if it has one.
- How many feeds, folders and tags match, and how many more feeds are hidden. If the query is too short, it says how many characters you need.

They are hidden at first. The plugin remembers your choice and uses it for [article search](#find-an-article-by-title) too. Errors in a regular expression always appear below the field.

## Read the results

- The **Tags** section opens while your search matches a tag, even if you normally keep it closed. It shows only the matching tags.
- Folders open while they contain a match, and close again afterwards.
- If nothing matches, the sidebar shows **0 results** and **No matches found.**
- If **Settings → RSS Dashboard → Sidebar → Hide empty feeds/no unread articles** is on, feeds without unread articles stay hidden, even when they match. If this hides every match, the sidebar shows **0 shown** and says how many feeds are hidden.
- Screen readers announce the number of matching tags, folders and feeds. The count does not include folders shown only because they contain a match.

## Find an article by title

Article search is separate. It looks at the titles in the view that is open: all feeds, a folder, a feed or a tag.

1. Select **Menu** (☰) above the article list. You can also run **RSS Dashboard: Focus article search**.
2. Type in **Search articles...** and press `Enter`. There is no search button, and nothing changes until you press `Enter`. The number of matching articles appears above the list.
3. To see every article again, select **Clear search** (✕).

Select **Search settings** (the sliders icon) beside the field to show two more things. The plugin remembers whether you show them, together with the sidebar.

- An explanation of how the plugin reads your query.
- **Search in**: **This page** searches only the page of results you are on. **All articles** searches every page of the current view. Active filters still apply. _Added in 2.9.0._

Plain text ignores upper and lower case. To match capital letters exactly, turn on **Match case** in the field. _Added in 3.0.0._

You can also search with a regular expression, such as `/^OpenAI/i` or `/podcast|video/`. It uses the same flags and limits as sidebar search, but starts only when you press `Enter`. **Match case** does not affect it. _Added in 2.9.0._

## Related pages

- [Tags](../concepts/Tags.md)
- [Read and save articles](../get-started/Read-and-save-articles.md)
- [Filter articles by keyword](Filter-articles-by-keyword.md)
- [Keyboard shortcuts](../reference/Keyboard-shortcuts.md)
