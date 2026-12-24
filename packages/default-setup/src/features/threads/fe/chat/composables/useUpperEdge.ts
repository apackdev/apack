import { onBeforeUnmount, onMounted, shallowRef, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue';

export interface Edge {
  top: number;
  left: number;
  right: number;
}

/** A box that is cut off tells so at each hundredth of it that goes out of sight or comes back */
const HUNDREDTHS = Array.from({ length: 101 }, (_, percent) => percent / 100);

/**
 * Where a box has its upper edge, for what is drawn over the page there, and nothing while that edge is out of sight: the
 * chat is cut off from above as it is folded away, and another page stands there then.
 */
export function useUpperEdge(box: MaybeRefOrGetter<HTMLElement | null | undefined>): Readonly<Ref<Edge | undefined>> {
  const edge = shallowRef<Edge>();
  let isInSight = false;

  // Nothing says that a box has moved, so it is asked with every frame, and drawn anew only when it has
  let frame = 0;
  function follow() {
    const at = isInSight ? toValue(box)?.getBoundingClientRect() : undefined;
    const held = edge.value;
    if (at?.top !== held?.top || at?.left !== held?.left || at?.right !== held?.right) {
      edge.value = at && { top: at.top, left: at.left, right: at.right };
    }
    frame = requestAnimationFrame(follow);
  }
  onMounted(follow);
  onBeforeUnmount(() => cancelAnimationFrame(frame));

  watch(
    () => toValue(box),
    (element, _before, onCleanup) => {
      isInSight = false;
      if (!element) return;
      const observer = new IntersectionObserver(
        (entries) => {
          const { intersectionRect: seen, boundingClientRect: whole } = entries.at(-1)!;
          // One that is all cut off still counts as touching what cuts it
          isInSight = seen.height > 0 && seen.top <= whole.top + 1;
        },
        { threshold: HUNDREDTHS },
      );
      observer.observe(element);
      onCleanup(() => observer.disconnect());
    },
    { immediate: true },
  );
  return edge;
}
