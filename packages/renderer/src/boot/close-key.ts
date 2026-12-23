import { shortcutOf } from '@apackdev/sdk/utils/pure';

/**
 * Closes this window on the key that closes one, ⌘W on a Mac and Ctrl+W elsewhere, once everything in it has had the key
 * and left it. The browser closes a tab with it and a shell deletes a word, which is why the main process leaves it to
 * the page: only the page knows that something here had a use for it.
 */
export function closeOnItsKey(): void {
  window.addEventListener(
    'keydown',
    (event) => {
      // Held down, it goes on from what the first press closed
      if (event.repeat || shortcutOf(event) !== 'cmd+w') return;
      // The event ends at the window, and what is added to it now is the last that hears it, whatever a surface adds and
      // when. One that is stopped on its way was taken, and leaves this for the next, which it is not about
      window.addEventListener(
        'keydown',
        (last) => {
          if (last === event && !event.defaultPrevented) window.electronAPI?.windowControls.close();
        },
        { once: true },
      );
    },
    { capture: true },
  );
}
