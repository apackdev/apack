// Whether what an agent asks takes the focus as it comes up. It does where the person goes about the chat with the keys, so
// that several requests in a row are answered without looking for the next. It never does while they write, or when they
// can't see where the focus is: a space would then give a permission nobody read.

/** The person answered the last request with the keys, and has pressed nothing with the pointer since */
let answeredWithKeys = false;
const forget = () => void (answeredWithKeys = false);

/** An element shows that it has the focus to whoever is on the keyboard */
const showsFocus = (element: Element) => element.matches(':focus-visible');

export function noteAnswered(block: HTMLElement): void {
  const active = document.activeElement;
  answeredWithKeys = active !== null && block.contains(active) && showsFocus(active);
  document.addEventListener('pointerdown', forget, { capture: true, once: true });
}

/** Whether what comes up now is what the person presses next */
export function isNextToPress(): boolean {
  const active = document.activeElement;
  // The block that was answered is gone from view, and the focus with it
  if (!active || active === document.body) return answeredWithKeys;
  return showsFocus(active) && active.closest('[data-message-id]') !== null && !isWrittenIn(active);
}

const isWrittenIn = (element: Element) => element.matches('input, textarea, select') || (element as HTMLElement).isContentEditable;

/**
 * Gives the focus to the first thing in it that the tab key would stop at. A key that is still down from the press before
 * doesn't press it too
 */
export function focusFirst(part: HTMLElement): void {
  const first = part.querySelector<HTMLElement>('button:not(:disabled, [tabindex="-1"]), input, textarea');
  first?.focus();
  if (first instanceof HTMLButtonElement) first.addEventListener('keydown', (event) => event.repeat && event.preventDefault());
}
