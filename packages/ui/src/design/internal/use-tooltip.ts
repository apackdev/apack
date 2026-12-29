import { onBeforeUnmount, shallowRef } from 'vue';

/** How long the pointer or the focus rests on something before it is explained */
const DELAY_MS = 500;
/** How soon after one tooltip the next shows at once, for a pointer that goes along a row of buttons */
const NEXT_MS = 300;

let lastHiddenAt = -Infinity;

/**
 * When a tooltip shows: `on` goes on the element it is about, which `anchor` holds while the tooltip is shown. `show` shows
 * it without the pointer or the focus resting there. A press, a key and a scroll hide it.
 *
 * The pointer has to have been moved there. One that rests enters an element too, as what was over it goes away: whoever
 * opened a dialog with the mouse would find the button's tooltip over what they chose in it.
 */
export function useTooltip() {
  const anchor = shallowRef<Element>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Whether the pointer was moved on the element since it entered it, which is told once */
  let isPointedAt = false;

  function show(element: Element) {
    anchor.value = element;
    window.addEventListener('keydown', hide, true);
    window.addEventListener('scroll', hide, true);
  }

  function hide() {
    clearTimeout(timer);
    if (!anchor.value) return;
    anchor.value = undefined;
    lastHiddenAt = performance.now();
    window.removeEventListener('keydown', hide, true);
    window.removeEventListener('scroll', hide, true);
  }

  function rest(event: Event) {
    const element = event.currentTarget as Element;
    clearTimeout(timer);
    timer = setTimeout(show, performance.now() - lastHiddenAt < NEXT_MS ? 0 : DELAY_MS, element);
  }

  onBeforeUnmount(hide);

  return {
    anchor,
    show,
    on: {
      onPointermove: (event: PointerEvent) => {
        if (isPointedAt || event.pointerType === 'touch') return;
        isPointedAt = true;
        rest(event);
      },
      onPointerleave: () => {
        isPointedAt = false;
        hide();
      },
      onPointerdown: hide,
      onFocus: (event: FocusEvent) => (event.currentTarget as Element).matches(':focus-visible') && rest(event),
      onBlur: hide,
    },
  };
}
