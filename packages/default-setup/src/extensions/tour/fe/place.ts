// Where the ring and the card of a tour are: the ring around what is talked of, and the card out of the way of both.
import { onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import type { Find } from './find.ts';

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** What tells that something may have moved, beside a change of the page: nothing does of itself */
const MOVES = ['resize', 'scroll', 'transitionend', 'animationend'];

/** A box around what `about` finds, which goes with it while it is on its way to its place. Without anything to find it stays */
export function useRing(about: Ref<Find | undefined>): Readonly<Ref<Box>> {
  const ring = shallowRef<Box>({ left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 });
  const measure = () => {
    const found = about.value?.();
    if (!found) return;
    const now = around(found);
    // It is itself a part of the page that changes
    if (JSON.stringify(now) !== JSON.stringify(ring.value)) ring.value = now;
  };
  const changes = new MutationObserver(measure);
  watch(about, () => {
    changes.disconnect();
    if (about.value) changes.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    measure();
  });
  for (const type of MOVES) window.addEventListener(type, measure, { capture: true, passive: true });
  onScopeDispose(() => {
    changes.disconnect();
    for (const type of MOVES) window.removeEventListener(type, measure, { capture: true });
  });
  return ring;
}

/** A little off what is in it, and no further than the window goes */
function around(element: Element): Box {
  const { x, y, right, bottom } = element.getBoundingClientRect();
  const left = Math.max(4, x - 5);
  const top = Math.max(4, y - 5);
  return { left, top, width: Math.min(innerWidth - 4, right + 5) - left, height: Math.min(innerHeight - 4, bottom + 5) - top };
}

type Corner = Pick<Box, 'left' | 'top'>;

/** The corner where a card of that size hides least of `keepClear`. It stays in the one it is in where that is as good */
export function cornerFor({ width, height }: Pick<Box, 'width' | 'height'>, keepClear: readonly Box[], now?: Corner): Corner {
  const right = innerWidth - width - 24;
  const bottom = innerHeight - height - 24;
  const corners = [
    { left: right, top: bottom },
    { left: 96, top: bottom },
    { left: right, top: 56 },
    { left: 96, top: 56 },
  ];
  const hides = ({ left, top }: Corner) => keepClear.reduce((sum, box) => sum + overlap({ left, top, width, height }, box), 0);
  const isStillThere = corners.some(({ left, top }) => left === now?.left && top === now.top);
  return (isStillThere ? [now!, ...corners] : corners).reduce((best, one) => (hides(one) < hides(best) ? one : best));
}

function overlap(a: Box, b: Box): number {
  const wide = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const high = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return Math.max(0, wide) * Math.max(0, high);
}
