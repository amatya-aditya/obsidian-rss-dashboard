# Search the sidebar

Sidebar search filters the dashboard sidebar by **feed**, **folder**, and **tag**. It does not look inside articles; to find an article by title, use [article search](#find-an-article-by-title) instead.

## Open and clear search

On desktop:

1. Open RSS Dashboard and make sure the sidebar is visible.
2. Select **Search** (the magnifier) in the sidebar toolbar. The **Search sidebar** field opens above the feed list, and focus moves into it.
3. Type a query. Results update as you type, and the field keeps focus and your caret.

On mobile:

1. Open the sidebar drawer.
2. Tap **Search** in the sidebar toolbar. The field sits above the results in the drawer.

To clear the query, use the clear (✕) button inside the field or delete the text. The full sidebar returns, along with the Tags and folder states you had before searching.

To close search, select **Search** again. Your text is kept and filtered results come back the next time you open search.

## Search settings

**Search settings** (the sliders button beside the field) shows or hides the search options:

- While the field is empty, a reminder of the query forms you can use.
- Once you type, a breakdown of how the query is read: plain text or regex, its pattern and flags, and the qualifier if there is one.
- The number of matching feeds, folders, and tags, and how many more feeds the unread setting hides. If the query is too short to filter, it says how many characters you need instead.

The options are hidden by default. The button looks pressed while they are shown, and the choice is remembered and shared with **Search settings** in [article search](#find-an-article-by-title). Errors in a regex always show below the field, whether or not the options are open.

## What a query searches

A plain query starts filtering at three characters. A query with a qualifier starts at one character. Matching is case-insensitive.

| Query              | What it searches                                                                                                        |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `Saved`            | Feed titles and the folder paths they live in, folder names and paths, and tag names. All matching kinds show together. |
| `feed:News`        | Feed titles and their folder paths. Shows matching feeds and the folders needed to reach them.                          |
| `folder:Tech`      | Folder names and paths. Shows matching folders and the eligible feeds inside them.                                      |
| `tag:#Saved`       | Tag names and feeds with at least one article tagged with a matching tag.                                               |
| `tag:Saved`        | The same as `tag:#Saved`. The leading `#` is optional and both forms are equivalent.                                    |
| `/^Science$/i`     | Every Sidebar value whose full name or path is `Science`, ignoring case.                                                |
| `tag:/^science$/i` | Full tag names equal to `science`, ignoring case, and feeds that use those tags.                                        |

Use one qualifier at the start of the query. These aliases work too: `feeds:`, `folders:`, `path:`, and `tags:`. A second qualifier is treated as search text, and an unknown prefix such as `title:` is plain text.

- **Feeds and folders** use case-insensitive substring matching. Every whitespace-separated word must appear in that entity's name and path. For example, `daily news` matches a feed titled "Daily technology news" and a feed titled "Daily cooking" inside a `News` folder.
- **Tags** use a case-insensitive literal prefix. `Sav` matches `Saved`, but `ave` and `Save*` do not. There are no wildcards, typo correction, or nested-tag rules. A bare `#Saved` without the `tag:` qualifier is plain search text, so it does not match the tag.
- **Regex** uses complete slash-delimited JavaScript expressions such as `/^Science$/i`. Regex is case-sensitive unless you add `i`; `m`, `s`, and `u` are also supported. Regex checks each feed, folder/path, and tag value separately. In a tag query, it checks the full tag name, while plain tag search keeps its prefix behavior. A complete expression can follow a qualifier, as in `tag:/^science$/i`.
- Sidebar search stays live with its 150 ms debounce. Regex starts after three pattern characters when unqualified or one when qualified; slashes and flags do not count. Incomplete slash text remains a plain query. Invalid patterns, unsupported flags, and searches that exceed the 250 ms worker limit show an error beside the field and keep the last complete results.
- A blank field, a bare qualifier such as `feed:`, and `tag:#` leave the sidebar unchanged and show no result message.

## Results and announcements

- The **Tags** section appears while a query matches tags, even if you normally keep it collapsed. During filtering it shows only the matching tag rows. When filtering stops (clearing, closing search, or shortening the query below its minimum length), the section returns to your previous collapsed or expanded state.
- Folders open temporarily so their matching feeds are reachable. They return to their previous state when filtering stops.
- A tag row can match even when the tag has no articles. A feed can match because one of its articles carries a matching tag, even if that tag has no row in the Tags section.
- If **Settings → Sidebar → Hide empty feeds/no unread articles** is on, matching feeds with no unread articles stay hidden. The sidebar reports how many matching feeds are hidden. When every match is hidden, it explains that instead of showing **No matches found.**
- One polite status message announces the settled result: the number of matching tag rows, directly matched folders, and feeds shown, plus any feeds hidden by the unread setting. Ancestor folders shown only to reach a result are not counted.
- Focus stays in the search field as results change. If you have moved focus to a row that survives the update, it stays there; if the row disappears, focus returns to the search field.
- A true miss shows **0 results** and **No matches found.**

## Examples

- `Saved` — shows a feed named "Saved ideas", a folder named `Saved archive`, and every feed whose articles carry a tag starting with "Saved".
- `tag:#Sav` — shows tags `Saved` and `Saved/later`, plus the feeds that use them.
- `feed:Tech` — shows a feed whose title contains "Tech" and a feed titled "Weekly roundup" that lives under `News/Tech`, together with its ancestor folders.
- `folder:News` — shows the `News` folder and all eligible feeds beneath it, opening collapsed folders as needed.
- `ave` — a true miss even when a `Saved` tag exists, because tag matching only checks the start of the name.
- `tag:/^science$/i` — matches only the full tag name `science`, regardless of case, and shows feeds that use it.

## Find an article by title

Sidebar search covers feeds, folders, and tags only, so an article title or body is never a sidebar match.

To search articles, open the dashboard's **Menu** (☰) button above the article list and type in **Search articles...**. You can also run **Focus article search** from the command palette. Article search covers the article view you are in; it is separate from sidebar search.

- Press Enter to apply the query; there is no separate Search button. Editing the query, the **Search in** scope, or **Match case** changes nothing until you do. Emptying the field clears the applied search straight away.
- Plain text ignores case. Turn on **Match case** (the button inside the field) to match capital letters exactly.
- **Regex** uses a complete slash-delimited JavaScript expression, such as `/^OpenAI/i` or `/podcast|video/`. Its own flags decide case: it is case-sensitive unless you add `i`, and **Match case** does not change it. `m`, `s`, and `u` are also supported.
- **Search settings** (the sliders button beside the field) shows or hides the search options: a breakdown of how the current query will be read (plain text or regex, its pattern and flags, and Match case), and the **Search in** scope. The button looks pressed while they are shown. They are hidden by default, and the dashboard remembers your choice, which sidebar search shares. While they are hidden, searches keep the scope you last chose.
- The count of matching articles appears above the list once a search is applied.
