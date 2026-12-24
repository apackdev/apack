/**
 * Keeps where the person is, for what opens over it, and answers how to give the focus back once that has closed. What had
 * it can't always take it then: a button may be drawn only under the pointer, or be gone with its row. It goes to the
 * nearest thing around that takes it, such as the list the button is in.
 */
export function keepFocus(): () => void {
  const around: Element[] = [];
  for (let at = document.activeElement; at; at = at.parentElement) around.push(at);
  return () => {
    for (const element of around) {
      if (element instanceof HTMLElement) element.focus({ preventScroll: true });
      if (document.activeElement === element) return;
    }
  };
}
