/**
 * Listeners, for an element around a Monaco editor, that let Tab leave it when it is pressed right after Escape, as it
 * leaves the app's other text editors (`tiptap/composables/internal/tab-exit.ts`).
 *
 * Monaco keeps to itself a key it had a use for: an Escape that closes a suggestion or drops a selection never comes
 * back out to `keydown`, and so is not one that asks to leave.
 */
export function createCodeTabExit() {
  let escaped = false;
  return {
    /** On the way in, ahead of Monaco */
    keydownCapture(event: KeyboardEvent): void {
      // Tab is kept from Monaco, which would indent, and left for the browser to move the focus with
      if (event.key === 'Tab' && escaped) event.stopPropagation();
      // Shift is on its way to Shift+Tab
      if (event.key !== 'Shift') escaped = false;
    },
    /** On the way out, with what Monaco had no use for */
    keydown(event: KeyboardEvent): void {
      if (event.key === 'Escape') escaped = true;
    },
    mousedown(): void {
      escaped = false;
    },
  };
}
