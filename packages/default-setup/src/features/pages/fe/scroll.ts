import { onBeforeUnmount, onMounted, type ShallowRef } from 'vue';

/** How far each page was scrolled when it was left, for as long as the window is there */
const left = new Map<string, number>();

/** Shows what is called `name` from where it was left */
export function useKeptScroll(name: () => string, scroller: Readonly<ShallowRef<HTMLElement | null>>): void {
  let stop = () => {};
  onMounted(() => {
    const element = scroller.value;
    const wanted = left.get(name()) ?? 0;
    if (!element || wanted === 0) return;
    // Its text and its pictures take a while to be as high as they were
    const growing = new ResizeObserver(() => {
      element.scrollTop = wanted;
      if (element.scrollTop >= wanted - 1) stop();
    });
    stop = () => growing.disconnect();
    for (const part of element.children) growing.observe(part);
    // Whoever scrolls before that has a place of their own
    element.addEventListener('wheel', stop, { once: true, passive: true });
    element.addEventListener('keydown', stop, { once: true });
  });
  onBeforeUnmount(() => {
    stop();
    if (scroller.value) left.set(name(), scroller.value.scrollTop);
  });
}
