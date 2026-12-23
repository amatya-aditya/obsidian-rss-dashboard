---
type: reference
since: 2.3.0
verified: a39ca281
---

# Keyboard shortcuts

This page lists every key that works in the dashboard, the Reader and the sidebar, and every command you can give a hotkey.

To see the keys inside Obsidian, do one of these:

- Press `?` while the dashboard or the Reader has focus.
- Run the command **Show keyboard shortcuts**.
- Go to **Settings → RSS Dashboard → General** and select **View** next to **Keyboard shortcuts**.

To keep a copy, select **Save keyboard shortcuts to a vault note** in that window. The note is named `keyboard-shortcuts.md` and is saved in your **Save path** folder. An existing note with that name in that folder is moved to the trash.

## When the keys work

- The keys act on the view that has focus. Select the dashboard, the Reader or the sidebar first.
- They do nothing while you type in a text field or while a dialog is open.
- Dashboard keys do nothing while a button or link has focus.
- They do nothing together with `Ctrl`, `Cmd` or `Alt`, so your Obsidian hotkeys keep working.
- If you hold a key, only the keys that move between articles or sidebar items, scroll, or change the font size repeat. All other keys act once.
- You cannot change these keys. To use other ones, give the matching command a hotkey.

## General Navigation

| Shortcut | Action           |
| -------- | ---------------- |
| ?        | Open help dialog |
| Esc      | Close dialog     |

## Dashboard View

These keys work while the dashboard has focus. `r` refreshes what you are viewing: one feed, a folder, the feeds with the selected tags, or all feeds.

| Shortcut               | Action                                               |
| ---------------------- | ---------------------------------------------------- |
| Shift + s              | Focus sidebar                                        |
| Shift + r              | Focus reader view                                    |
| Shift + 1              | All articles filter                                  |
| Shift + 2              | Unread articles filter                               |
| Shift + 3              | Read articles filter                                 |
| Shift + C              | Fetch or restore cover image                         |
| 1                      | List view                                            |
| 2                      | Card view                                            |
| 3                      | Feed view                                            |
| r                      | Refresh feed                                         |
| ArrowUp / ArrowDown    | Move article selection up / down                     |
| ArrowLeft / ArrowRight | Move article selection left / right (card view only) |
| o / Enter              | Open article in reader pane                          |
| Space / Shift + Space  | Select next / previous article without opening       |
| `                      | Select first article                                 |
| k                      | Close reader pane                                    |
| j                      | Open previous article                                |
| l                      | Open next article                                    |
| m                      | Mark article read/unread toggle                      |
| ,                      | Mark article read and open next                      |
| Shift + a              | Mark all as read                                     |
| f                      | Star/Unstar article                                  |
| Shift + f              | Toggle video focus mode                              |
| t                      | Add tags to article                                  |
| s                      | Save to notes                                        |

The backquote key returns the list to the start of the current view and selects
the first article without opening it. If you are on a later page, it goes back to
page 1. The view, filters and search stay as they are. The key does nothing when
the view has no articles. It also does not work on keyboard layouts where you
need `AltGr` to type it.

## Reader View

| Shortcut               | Action                       |
| ---------------------- | ---------------------------- |
| Shift + d              | Focus dashboard view         |
| Shift + s              | Focus sidebar                |
| Shift + r              | Focus reader view            |
| ArrowUp / ArrowDown    | Scroll article up/down       |
| ArrowLeft / ArrowRight | Scroll article left/right    |
| PageUp / PageDown      | Scroll by one page           |
| Home / End             | Jump to start/end of article |
| = / +                  | Increase font size           |
| - / \_                 | Decrease font size           |
| 0                      | Reset font size              |

## Article Manipulation

These keys work the same in the dashboard and in the Reader.

| Shortcut  | Action                          |
| --------- | ------------------------------- |
| k         | Close reader pane               |
| j         | Open previous article           |
| l         | Open next article               |
| m         | Mark article read/unread toggle |
| ,         | Mark article read and open next |
| Shift + a | Mark all as read                |
| f         | Star/Unstar article             |
| Shift + f | Toggle video focus mode         |
| t         | Add tags to article             |
| s         | Save to notes                   |

`j` and `l` open the previous or next article in the Reader, even when it was
closed. `k` closes the Reader and does nothing when no Reader is open.

## Sidebar Navigation

The arrow keys and `Shift + r` work this way only while the sidebar has focus. Press
`Shift + s` to move there. While the sidebar has focus, `Enter` alone also opens the
focused item.

| Shortcut                  | Action               |
| ------------------------- | -------------------- |
| Shift + l                 | Next item            |
| Shift + j                 | Previous item        |
| ArrowUp / ArrowDown       | Move focused item    |
| ArrowLeft / ArrowRight    | Jump between folders |
| Shift + o / Shift + Enter | Open focused item    |
| Shift + x                 | Open/Collapse folder |
| Shift + d                 | Delete folder/feed   |
| Shift + r                 | Rename folder/feed   |

## Player keys

_Added in 3.0.0._

| Shortcut  | Action                                                                                     |
| --------- | ------------------------------------------------------------------------------------------ |
| Shift + m | Add a timestamp to the saved note, while the podcast or YouTube player controls have focus |

## Commands without default hotkeys

No command has a default hotkey. To add one, go to **Settings → Hotkeys** and search for `RSS Dashboard`.

### Always available

| Command                        | Action                                                                                                                                                                 |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open dashboard                 | Open the dashboard                                                                                                                                                     |
| Open RSS Discover              | Open the Discover page                                                                                                                                                 |
| Refresh feeds                  | Refresh all feeds                                                                                                                                                      |
| Apply feed limits to all feeds | Run retention on all feeds now                                                                                                                                         |
| Import OPML/XML                | Import feeds from a file                                                                                                                                               |
| Export OPML                    | Export your feeds to a file                                                                                                                                            |
| Import starred articles        | Import starred articles from another reader                                                                                                                            |
| Import user preferences        | Import your preferences                                                                                                                                                |
| Export user preferences        | Export your preferences                                                                                                                                                |
| Show keyboard shortcuts        | Open the list of keys                                                                                                                                                  |
| Toggle video focus mode        | Show only the video, without its description                                                                                                                           |
| Toggle podcast chapter markers | Show or hide chapter markers on the seek bar                                                                                                                           |
| Toggle version in status bar   | Show or hide the plugin version in the status bar                                                                                                                      |
| Open settings: (page name)     | Open one settings page. There is a command for each page: general, storage, display, sidebar, media, article saving, highlights, rules, tags, import/export and about. |

### While a dashboard is open

| Command                             | Action                                               |
| ----------------------------------- | ---------------------------------------------------- |
| Toggle sidebar                      | Show or hide the sidebar                             |
| Focus article search                | Move to the article search field                     |
| Clear dashboard filters             | Remove the active filters                            |
| Show all articles                   | Show read and unread articles                        |
| Show unread articles                | Show only unread articles                            |
| Show read articles                  | Show only read articles                              |
| Show starred articles               | Show only starred articles                           |
| Switch to list view                 | Use list view                                        |
| Switch to card view                 | Use card view                                        |
| Switch to feed view                 | Use feed view                                        |
| Collapse all folders                | Close all folders in the sidebar                     |
| Expand all folders                  | Open all folders in the sidebar                      |
| Mark all articles in view as read   | Mark the filtered articles as read, without asking   |
| Mark all articles in view as unread | Mark the filtered articles as unread, without asking |

### While the Reader is open

| Command                          | Action                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Go to next article in reader     | Open the next article                                                                                    |
| Go to previous article in reader | Open the previous article                                                                                |
| Close reader                     | Close the Reader                                                                                         |
| Toggle starred in reader         | Star or unstar the article                                                                               |
| Toggle read in reader            | Mark the article as read or unread                                                                       |
| Open tags menu in reader         | Open the tags menu                                                                                       |
| Open original article in browser | Open the article's web page                                                                              |
| Add podcast timestamp            | Add the current podcast position to the saved note. Listed only for a podcast that can take a timestamp. |
| Add YouTube timestamp            | Add the current video position to the saved note. Listed only while a YouTube video is open.             |

## Related pages

- [Search the sidebar](../how-to/Search-the-sidebar.md)
- [Read and save articles](../get-started/Read-and-save-articles.md)
- [Listen to podcasts](../how-to/Listen-to-podcasts.md)
- [How refresh works](../concepts/How-refresh-works.md)
