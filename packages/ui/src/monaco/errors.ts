// The errors Monaco throws and recovers from: it cancels its pending work as an editor goes, and its diff can ask for a
// range or a line that is gone. This module names no part of Monaco, so that a window, which reports any other uncaught
// error as fatal, can filter them before Monaco is there.
let installed = false;

/**
 * What a diff says of a text that has just got shorter: it is laid out once more with the pieces of the text before,
 * until the difference is worked out anew. Monaco caught it by then, as its own stack in the words tells: a line that
 * somebody else asks Monaco for, and it doesn't have, is said without one.
 */
const LINE_GONE = 'Illegal value for lineNumber\n\n';

/**
 * Whether an error is one that Monaco recovers from. Vue hands on those that an editor throws as it goes. A cancellation
 * is known as Monaco knows its own, by its name and its words: only a built window says in a stack which file is Monaco's.
 */
export function isRecoverableMonacoError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { name, message } = error;
  return (
    (name === 'Canceled' && message === 'Canceled')
    || message.includes('cannot be after endLineNumberExclusive')
    || message.startsWith(LINE_GONE)
  );
}

/**
 * Keeps the errors Monaco recovers from away from every `error` and `unhandledrejection` listener added after this:
 * listeners of one target run in the order they were added
 */
export function installMonacoErrorFilters(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (event) => {
    if (isRecoverableMonacoError(event.error)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (isRecoverableMonacoError(event.reason)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });
}
