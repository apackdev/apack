import { onScopeDispose } from 'vue';
import { useLastInputWasKey } from './internal/last-input.ts';

const onMac = () => /mac/i.test(navigator.platform);

const isMenuKey = (event: KeyboardEvent) =>
  (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) && !event.ctrlKey && !event.altKey && !event.metaKey;

/** The item a list that keeps the focus itself says its keys are on, which is what its menu is about */
const itemInside = (focused: Element) => {
  const id = focused.getAttribute('aria-activedescendant');
  return id ? document.getElementById(id) : null;
};

/** Asks for the context menu of an element as a right click at its lower left corner does */
function askForMenu(element: Element) {
  const { left, top, bottom } = element.getBoundingClientRect();
  // An element as tall as an editor or a terminal has its menu near its top, where the window has room for it
  const y = Math.min(bottom, top + 32);
  element.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: Math.max(left, 0) + 8,
      clientY: Math.max(y, 0),
    }),
  );
}

/**
 * Keys for what a mouse does with its right button and with a modifier held, for every control of a window. A window
 * uses it once, at its root:
 *
 * - Shift+F10 and the ContextMenu key ask for the context menu of whatever has the focus, so a menu opened by a
 *   `contextmenu` event has a key wherever its trigger holds something that can be focused. Its first item gets the focus.
 * - Enter with Cmd or Ctrl held clicks the focused button with that key held, as Enter with Shift held does by itself,
 *   so what a button does on a Cmd+click can be done from the keyboard. A list of the kit has keys of its own (`Tree`).
 */
export function useGestureKeys() {
  const lastInputWasKey = useLastInputWasKey();

  /**
   * Ahead of everything else, since Monaco and a terminal keep each key they are sent. Chromium makes the event itself
   * everywhere but on a Mac, over a text field with the system's own menu, so there the key only has to get past them.
   */
  function onMenuKey(event: KeyboardEvent) {
    const focused = document.activeElement;
    if (!isMenuKey(event) || !focused || focused === document.body) return;
    event.stopPropagation();
    const item = itemInside(focused);
    if (!item && !onMac()) return;
    event.preventDefault();
    // On Windows it is the key's release that asks for the menu, which is answered here already. A key held down asks once
    if (event.type === 'keydown' && !event.repeat) askForMenu(item ?? focused);
  }

  function onModifiedEnter(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.defaultPrevented || !(event.metaKey || event.ctrlKey)) return;
    if (!(event.target instanceof HTMLButtonElement) || event.target.disabled) return;
    event.preventDefault();
    // Held down, it would select and unselect the same thing over and over
    if (event.repeat) return;
    const { metaKey, ctrlKey, shiftKey, altKey } = event;
    event.target.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, metaKey, ctrlKey, shiftKey, altKey }),
    );
  }

  /**
   * reka-ui focuses the menu it opens, and its first item only while it knows a key was the last input, which it stops
   * following once the first component to use one of its menus is gone. So this does it, once reka-ui has had its turn.
   */
  function onFocusIn({ target }: FocusEvent) {
    if (!lastInputWasKey() || !(target instanceof HTMLElement) || target.getAttribute('role') !== 'menu') return;
    queueMicrotask(() => {
      if (document.activeElement !== target) return;
      target.querySelector<HTMLElement>('[role^="menuitem"]:not([data-disabled], :disabled)')?.focus();
    });
  }

  window.addEventListener('keydown', onMenuKey, true);
  window.addEventListener('keyup', onMenuKey, true);
  window.addEventListener('keydown', onModifiedEnter);
  document.addEventListener('focusin', onFocusIn);
  onScopeDispose(() => {
    window.removeEventListener('keydown', onMenuKey, true);
    window.removeEventListener('keyup', onMenuKey, true);
    window.removeEventListener('keydown', onModifiedEnter);
    document.removeEventListener('focusin', onFocusIn);
  });
}
