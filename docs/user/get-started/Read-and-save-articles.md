---
type: how-to
since: 1.0.0
verified: 9bb49ab4
covers:
  - src/components/article-filter-menu.ts
  - src/components/article-list/utils/article-row-swipe.ts
  - src/components/article-list/views/compact-list-row.ts
  - src/components/reader-content-versions.ts
  - src/modals/custom-save-modal.ts
  - src/services/article-saver.ts
  - src/utils/swipe-gesture.ts
  - src/views/reader-view.ts
  - src/views/youtube-notes.ts
---

# Read and save articles

Open articles in the Reader, play videos and podcasts, keep track of what you read, and save articles to your vault as notes. If the dashboard is still empty, [add your first feed](Add-your-first-feed.md).

## Open an article

1. In the sidebar, select **All feeds**, a folder or a feed.
2. Select an article. It opens in the Reader, beside the dashboard on desktop.
3. To go back, select **Back to dashboard** at the top of the Reader.

To open articles somewhere else, change **Settings → RSS Dashboard → General → Reader view location**. Desktop offers **Main view (split)**, **Main view (tab)**, **Right sidebar**, **Left sidebar** and **Inline (inside dashboard)**. A phone or tablet offers **Main view** and **Inline (inside dashboard)**.

To change the font, size, line height, alignment, paragraph spacing or colors, select **Reader settings** in the Reader toolbar. Each change shows in the article at once. **Light**, **Sepia** and **Dark** color the article only, and **Theme** follows your Obsidian theme. A tablet or desktop also has **Text width**.

At the end of an article, the **Up next** card opens the next article in the list that you opened it from, and **Previous** opens the one before it.

To find a word in the open article, press `Ctrl+F` (`Cmd+F` on macOS), or select **More actions → Find in article** on a phone. `Enter` goes to the next match, `Shift+Enter` to the previous one, and `Esc` closes the bar. The search covers the version of the article that you see.

To open the article in your browser, select **More actions** (the menu icon) in the Reader toolbar, then **Open in browser**. The same menu copies the article URL and the feed URL. For a podcast episode or a video, it also has the queue actions.

## Switch between RSS content and fetched content

_Added in 2.8.0._

An article can have two versions:

- **RSS content** is the text that the feed supplied. It can be the whole article or only a short summary.
- **Fetched content** is the text that the plugin takes from the article's own web page.

The Reader shows the RSS content first and fetches the page in the background. When the page is ready, select **Show fetched content**. Select **Show RSS content** to go back. Each version keeps its own reading position. A feed refresh, an import or a rotated tablet does not change the article you have open.

- Substack articles that arrive complete are not fetched until you select **Show fetched content**.
- If the site refuses the request or the page does not load, the Reader keeps the RSS content and tells you why. Select **Try again** to repeat the request. The plugin does not repeat it by itself for 24 hours.
- To open articles on the fetched version, turn on **Settings → RSS Dashboard → Display → Show fetched content first**. If you have already started to read when the page arrives, the text does not change. One feed can differ: use **Shown first** in the **Options** tab of its **Edit feed** window. _Added in 3.0.0._

## Watch a video

YouTube and Twitch videos play in the Reader. On iPhone and iPad, Twitch videos do not play there, so use **Watch on Twitch** to open them in Twitch. YouTube videos use the privacy-enhanced player at `youtube-nocookie.com`. **Watch on YouTube** opens the video on YouTube itself.

To hide the description, the related videos and the link, turn on **Settings → RSS Dashboard → Media → Video focus mode**.

### Add a timestamp to a video note

_Added in 3.0.0._

1. Play the YouTube video, then select **Add timestamp** below it. You can also press `Shift+M` while the Reader controls have focus.
2. The video's note opens with a new line under **Timestamps**. If the video has no saved note yet, the plugin saves one first. The cursor is ready for your comment.
3. Switch back to the Reader to continue the video.

Each line has a link that returns to that moment in the Reader, and a normal YouTube link that works anywhere. In Reading view, select the Reader link. In Live Preview, hold `Ctrl` or `Cmd` and select it on desktop, or tap it on mobile.

Your timestamps also appear as markers below the video. Below them, a list shows each time with your text. Select a line to jump to that moment. **Hide notes** and **Show notes** switch both off and on, and appear only when the note has timestamps. Live streams have no timestamps.

To capture while you type in the note, give **RSS Dashboard: Add YouTube timestamp** a hotkey in Obsidian's **Hotkeys** settings. It has none by default.

## Listen to a podcast

_Added in 2.0.0._

An episode opens in the podcast player, with the show's other episodes in a list. [Listen to podcasts](../how-to/Listen-to-podcasts.md) covers speed, chapters, timestamps and downloads for offline listening.

## Keep track of what you read

- **Read:** select **Mark as read** on an article. To mark articles when you open them, turn on **Settings → RSS Dashboard → Display → Automatically mark article "read" upon opening**. It is off by default.
- **Star:** select the star to keep an article easy to find. Old articles are deleted after a time, but starred and saved articles are kept by default. See [How retention works](../concepts/How-retention-works.md).
- **Tag:** select **Manage tags** to add or remove tags. See [Tags](../concepts/Tags.md).
- **Resume:** the plugin remembers where you stopped in a podcast or YouTube video. To turn this off, use **Settings → RSS Dashboard → Media → Remember playback progress**. Twitch videos always start again.

## Narrow down the article list

- Select **Filters** at the top of the dashboard to show only **Unread**, **Read**, **Saved**, **Starred**, **Podcast**, **Videos**, **Tagged** or **Untagged** articles. When you select several, **And** needs all of them to match and **Or** needs only one.
- Select **Menu** (☰) to limit the list by **Age**, from one hour to one year. The same menu has **Sort** (newest or oldest first), **Grouping** (by feed, date or folder), and the list, card and feed views. Feed and folder groups on a page are listed from A to Z, date groups follow **Sort**, and **Date > Feed** and **Folder > Feed** add a header for each feed.
- Use **Search articles...** in the same menu to [find an article by title](../how-to/Search-the-sidebar.md#find-an-article-by-title).

To organize the sidebar, drag feeds and folders to a new place. Select **Add folder** in the sidebar toolbar for a new folder.

## Fit more articles on the screen

_Added in 3.0.0._

In list view, select **Menu** (☰) and set **Style** to **Compact**. The same choice is **Settings → RSS Dashboard → Display → List density**.

- In a wide pane, each article is one line: the star, the feed, the title, the start of the text, its tags and the time. Point at a line to show its read, save and tags buttons.
- On a phone or in a narrow pane, each article is its title above the feed and the time. Small icons after the time show if it is starred, read or saved. There are no buttons. Swipe the article, or press and hold it to open the menu.

Both layouts show each tag as an icon in the color of the tag, up to four, and **+2** means two more tags. Point at the icons to see the names of the tags.

## Swipe an article to mark it read or star it

_Added in 3.0.0._

On a phone or tablet, swipe an article in the list:

| Swipe | Result                                 |
| ----- | -------------------------------------- |
| Right | Marks the article as read or as unread |
| Left  | Stars the article or removes its star  |

Let go when the color changes. If you let go earlier, nothing happens. When the swipe takes the article out of the list, for example in the **Unread** filter, a message offers **Undo**.

This works in the comfortable and the compact list. To turn it off, change **Settings → RSS Dashboard → General → Swipe article rows**. Card view and feed view have no swipes.

## Save an article to your vault

1. In the Reader toolbar, select **Save content**. On the dashboard, use the save button on the article.
2. Select **Save with default settings** to save at once, or **Save to custom folder...** to choose the folder, template and file name first.

The note goes into the `RSS articles` folder. It holds properties such as the title, date, feed, author, tags and link, followed by the article. It also gets the **Saved** tag. By default the note holds the fetched content. If the page cannot be fetched, it holds the RSS content.

To open the note again, select the save button once more. For a podcast episode, select the button and then **Open saved note**.

Change the folder, the version and the tag under **Settings → RSS Dashboard → Article saving**. To design the note yourself, see [Save articles with a custom template](../how-to/Save-articles-with-a-custom-template.md).

## Swipe between panels on a phone or tablet

_Added in 2.8.0._

Turn on **Settings → RSS Dashboard → General → Swipe between panels**. It is off by default, and desktop does not show it.

| Where you are                                     | Swipe | Result                                             |
| ------------------------------------------------- | ----- | -------------------------------------------------- |
| Dashboard                                         | Right | Opens the sidebar                                  |
| Dashboard                                         | Left  | Returns to the article you last opened or closed   |
| Sidebar                                           | Left  | Closes the sidebar                                 |
| Reader in its own tab                             | Right | Returns to the dashboard and closes the Reader tab |
| Article opened with **Inline (inside dashboard)** | Right | Closes the article                                 |

The plugin remembers the last article only until Obsidian closes.

A swipe that starts on an article in the list can belong to [that article](#swipe-an-article-to-mark-it-read-or-star-it). To change panels there, start the swipe at the left or right edge of the screen, or swipe on the title bar.

A swipe does nothing if it starts on a wide table or code block, a text field, a slider, the podcast seek bar, the row of sidebar icons or an enlarged image. Scrolling up and down is never treated as a swipe.

> [!WARNING]
> While this setting is on, Obsidian's own swipe gestures do not work inside RSS Dashboard. The feature also depends on parts of Obsidian that can change, so an Obsidian update can affect it.

## Refresh your feeds

Select the refresh button on the **All feeds** row in the sidebar, or run **RSS Dashboard: Refresh feeds**.

Automatic refresh is off by default. To turn it on, choose a time under **Settings → RSS Dashboard → General → Auto-refresh interval**. Feeds refresh only while Obsidian is open. See [How refresh works](../concepts/How-refresh-works.md).

## Related pages

- [Listen to podcasts](../how-to/Listen-to-podcasts.md)
- [Save articles with a custom template](../how-to/Save-articles-with-a-custom-template.md)
- [Filter articles by keyword](../how-to/Filter-articles-by-keyword.md)
- [Keyboard shortcuts](../reference/Keyboard-shortcuts.md)
- [How retention works](../concepts/How-retention-works.md)
