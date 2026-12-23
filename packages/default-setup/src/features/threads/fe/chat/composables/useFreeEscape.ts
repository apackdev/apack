import { onMounted, onUnmounted } from 'vue';

/** Where a press of Escape is the field's own: it leaves the text, or puts away what the field has open */
const TEXT = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .monaco-editor';

/** A menu, popover or dialog of reka-ui's, which closes on the press at the window and marks nothing. A tooltip is none */
const isLayerOpen = () =>
  [...document.querySelectorAll('[data-dismissable-layer]')].some((layer) => !layer.querySelector('[role="tooltip"]'));

/**
 * Hears Escape once nothing else in the window has used it. What is open and innermost takes the press, wherever it
 * listens: it stops the event, or prevents its default, which is read after every listener has had it.
 */
export function useFreeEscape(onEscape: () => void) {
  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.repeat || isLayerOpen()) return;
    if (event.target instanceof Element && event.target.closest(TEXT)) return;
    // The window is where the event ends, and what is added to it here is the last it reaches. An event stopped there
    // leaves this for the next one, which it is not about
    window.addEventListener(
      'keydown',
      (last) => {
        if (last === event && !event.defaultPrevented) onEscape();
      },
      { once: true },
    );
  }
  onMounted(() => document.addEventListener('keydown', onKeydown));
  onUnmounted(() => document.removeEventListener('keydown', onKeydown));
}
