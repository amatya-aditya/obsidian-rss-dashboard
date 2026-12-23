/**
 * Lets the Android Back button close a panel that is not an Obsidian window
 * (#2209). Back asks the newest open `Modal`, `Menu` or `PopoverSuggest` to
 * handle it, so an empty, hidden popover stands in for the panel.
 */
import { App, Platform, PopoverSuggest } from "obsidian";

/**
 * Calls `onBack` when Back is pressed while the returned release function has
 * not run yet. Call the release when the panel closes. Does nothing elsewhere
 * than in the Android app.
 */
export function closeOnAndroidBack(app: App, onBack: () => void): () => void {
  if (!Platform.isAndroidApp) return () => {};

  // Declared here so that importing this module needs no PopoverSuggest.
  class BackGuard extends PopoverSuggest<never> {
    override onHistoryBack(): void {
      this.close();
      onBack();
    }
    renderSuggestion(): void {}
    selectSuggestion(): void {}
  }

  const guard = new BackGuard(app);
  guard.open();
  // Opening also takes over the keyboard, which the panel does not want: Enter
  // and Escape must go on reaching whatever handled them before.
  app.keymap.popScope(guard.scope);
  // The empty popover must not show. Its element is not in the typings.
  (guard as unknown as { suggestEl?: HTMLElement }).suggestEl?.addClass(
    "rss-dashboard-back-guard",
  );
  return () => guard.close();
}
