---
type: reference
since: 2.3.0
verified: a39ca281
covers:
  - src/hotkeys/
  - src/modals/shortcut-help-modal.ts
---

# Keyboard shortcuts

This page lists every key that works in the dashboard, the Reader and the sidebar.

To see the keys inside Obsidian, do one of these:

- Press `?` while the dashboard or the Reader has focus.
- Run the command **Show keyboard shortcuts**.
- Go to **Settings → RSS Dashboard → General** and select **View** next to **Keyboard shortcuts**.

To keep a copy, select **Save keyboard shortcuts to a vault note** in that window. The note is named `keyboard-shortcuts.md` and is saved in your **Save path** folder. An existing note with that name in that folder is moved to the trash.

## When the keys work

- The keys act on the view that has focus. Select the dashboard, the Reader or the sidebar first.
- They do nothing while you type in a text field or while a dialog is open.
- Dashboard keys do nothing while a button or link has focus.
- Except for **Find in article**, they do nothing together with `Ctrl`, `Cmd` or `Alt`, so your Obsidian hotkeys keep working.
- If you hold a key, only the keys that move between articles or sidebar items, scroll, or change the font size repeat. All other keys act once.
- You cannot change these keys. To use other ones, give the matching [command](Commands.md) a hotkey.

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
| d                      | Delete article                                       |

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
| Ctrl + f / Cmd + f     | Find in article              |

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
| d         | Delete article                  |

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

## Related pages

- [Commands](Commands.md)
- [Search the sidebar](../how-to/Search-the-sidebar.md)
- [Read and save articles](../get-started/Read-and-save-articles.md)
- [Listen to podcasts](../how-to/Listen-to-podcasts.md)
- [How refresh works](../concepts/How-refresh-works.md)
