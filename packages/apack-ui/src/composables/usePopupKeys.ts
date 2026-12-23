import { onScopeDispose, watch } from 'vue';
import { useLastInputWasKey } from './internal/last-input.ts';

export interface PopupKeys {
  isOpen: () => boolean;
  close: () => void;
  /** The popup's element when it is a menu, whose buttons the arrow keys move between */
  menu?: () => HTMLElement | null | undefined;
  /** The popup's element when it is not a menu, for one that stays on the page while it is animated away */
  popup?: () => HTMLElement | null | undefined;
}

/** The popups open now, the innermost last */
const openPopups: PopupKeys[] = [];

/**
 * The keys a popup drawn by hand answers to while it is open: Escape closes it, and the arrows walk a menu's buttons,
 * the first of which has the focus when the menu was opened by a key.
 *
 * It listens ahead of everything else and keeps the keys it uses, so Escape closes the menu and not the dialog behind
 * it, and an arrow moves into a menu opened over an editor rather than moving the editor's cursor. With one popup open
 * over another only the one opened last answers. A popup used from the keyboard gives the focus back when it closes.
 */
export function usePopupKeys(keys: PopupKeys) {
  const { isOpen, close, menu, popup } = keys;
  const lastInputWasKey = useLastInputWasKey();
  let focusedBefore: Element | null = null;
  let usedKeys = false;
  let opened: HTMLElement | null | undefined;

  const menuItems = () => Array.from(menu?.()?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? []);

  function onKeydown(event: KeyboardEvent) {
    if (event.isComposing || openPopups.at(-1) !== keys) return;
    if (event.key === 'Escape') {
      close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const items = menuItems();
      if (items.length === 0) return;
      const focused = items.indexOf(document.activeElement as HTMLElement);
      const down = event.key === 'ArrowDown';
      const next = focused < 0 ? (down ? 0 : items.length - 1) : focused + (down ? 1 : -1);
      items[(next + items.length) % items.length].focus();
    } else {
      return;
    }
    usedKeys = true;
    event.preventDefault();
    // The popup under this one listens on the window too, and would take the key once this one is off the list
    event.stopImmediatePropagation();
  }

  const stopListening = () => {
    window.removeEventListener('keydown', onKeydown, true);
    const index = openPopups.indexOf(keys);
    if (index !== -1) openPopups.splice(index, 1);
  };

  watch(
    isOpen,
    (open) => {
      if (open) {
        focusedBefore = document.activeElement;
        usedKeys = lastInputWasKey();
        opened = (menu ?? popup)?.();
        openPopups.push(keys);
        window.addEventListener('keydown', onKeydown, true);
        if (usedKeys) menuItems()[0]?.focus();
        return;
      }
      stopListening();
      // The browser drops the focus on the body when the element that had it is removed, which a popup that is animated
      // away has yet to be
      const active = document.activeElement;
      const isLost = active === document.body || opened?.contains(active);
      if (usedKeys && isLost && focusedBefore instanceof HTMLElement) focusedBefore.focus();
      focusedBefore = null;
      opened = undefined;
    },
    { flush: 'post' },
  );

  onScopeDispose(stopListening);
}
