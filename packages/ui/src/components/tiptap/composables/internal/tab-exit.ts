import type { EditorView } from '@tiptap/pm/view';

/** What a screen reader adds to an editor's name, since nothing on screen says how to leave it */
export const TAB_EXIT_HINT = 'Press Escape, then Tab to leave the editor';

/**
 * DOM event handlers that let Tab leave an editor when it is pressed right after Escape, and the count of Escapes that
 * go by.
 *
 * Tab alone belongs to the text, where it indents, so without this someone who has no mouse could not get out. They
 * run ahead of the editor's own key handling: answering true keeps the key from it, and leaves the browser to move
 * the focus.
 */
export function createTabExit(isSuggestionActive: (view: EditorView) => boolean) {
  let escapes = 0;
  return {
    /** How many times in a row Escape has been pressed, the press being handled included */
    escapes: () => escapes,
    handleDOMEvents: {
      keydown(view: EditorView, event: KeyboardEvent): boolean {
        if (event.key === 'Tab' && escapes > 0) {
          escapes = 0;
          // A form around the editor may have a use of its own for Tab
          event.stopPropagation();
          return true;
        }
        // Shift is on its way to Shift+Tab, and the Escape that closes a suggestion is spent on that,
        // and one held down is pressed once
        if (event.key !== 'Shift' && !event.repeat) escapes = event.key === 'Escape' && !isSuggestionActive(view) ? escapes + 1 : 0;
        return false;
      },
      mousedown(): boolean {
        escapes = 0;
        return false;
      },
      blur(): boolean {
        escapes = 0;
        return false;
      },
    },
  };
}
