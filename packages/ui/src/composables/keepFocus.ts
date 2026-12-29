/** Whether an element shows that it has the focus, as it does to whoever came to it with the keys */
export const showsFocus = (element: Element): boolean => element.matches(':focus-visible');

/**
 * Gives an element the focus, which it shows only where `isShown` says so. Left to itself, Chromium shows nearly any focus
 * that a script gives: whoever opened a menu with the mouse would find its button outlined once the menu has closed, and
 * the button's tooltip over what they chose.
 */
export function giveFocus(element: HTMLElement, { isShown }: { isShown: boolean }): void {
  // TypeScript's DOM types don't have the option yet
  element.focus({ preventScroll: true, focusVisible: isShown } as FocusOptions);
}

/**
 * Keeps where the person is, for what opens over it, and answers how to give the focus back once that has closed, shown as
 * it was before. What had it can't always take it then: a button may be drawn only under the pointer, or be gone with its
 * row. It goes to the nearest thing around that takes it, such as the list the button is in. It answers whether any did.
 */
export function keepFocus(): () => boolean {
  const around: HTMLElement[] = [];
  for (let at = document.activeElement; at && at !== document.body; at = at.parentElement) {
    if (at instanceof HTMLElement) around.push(at);
  }
  const isShown = around.length > 0 && showsFocus(around[0]);
  return () =>
    around.some((element) => {
      giveFocus(element, { isShown });
      return document.activeElement === element;
    });
}
