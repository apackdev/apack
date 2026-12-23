import type { EditorView } from '@tiptap/pm/view'

/** What a screen reader adds to an editor's name, since nothing on screen says how to leave it */
export const TAB_EXIT_HINT = 'Press Escape, then Tab, to leave the text'

/**
 * DOM event handlers that let Tab leave an editor when it is pressed right after Escape.
 *
 * Tab alone belongs to the text, where it indents, so without this someone who has no mouse could not get out. They
 * run ahead of the editor's own key handling: answering true keeps the key from it, and leaves the browser to move
 * the focus.
 */
export function createTabExit(isSuggestionActive: (view: EditorView) => boolean) {
  let escaped = false
  return {
    keydown(view: EditorView, event: KeyboardEvent): boolean {
      if (event.key === 'Tab' && escaped) {
        escaped = false
        // A form around the editor may have a use of its own for Tab
        event.stopPropagation()
        return true
      }
      // Shift is on its way to Shift+Tab, and the Escape that closes a suggestion is spent on that
      if (event.key !== 'Shift') escaped = event.key === 'Escape' && !isSuggestionActive(view)
      return false
    },
    mousedown(): boolean {
      escaped = false
      return false
    },
  }
}
