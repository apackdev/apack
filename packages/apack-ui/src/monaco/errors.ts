// The errors Monaco throws and recovers from: it cancels its pending work as an editor goes, and its diff can ask for a
// range that is gone. This module names no part of Monaco, so that a window, which reports any other uncaught error as
// fatal, can filter them before Monaco is there.
let installed = false;

/** Whether an error is one that Monaco recovers from. Vue hands on those that an editor throws as it goes. */
export function isRecoverableMonacoError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const origin = error.stack?.split('\n').find((line) => line.trimStart().startsWith('at ')) ?? '';
  return (
    error.message.includes('cannot be after endLineNumberExclusive')
    || (error.name === 'Canceled' && error.message === 'Canceled' && /\/monaco(?:-editor|-[A-Za-z0-9_-]+\.js)/.test(origin))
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
