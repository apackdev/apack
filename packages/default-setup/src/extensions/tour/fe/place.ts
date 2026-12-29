// Where a tour's ring and card are: the ring around what is talked of, and the card right beside that, or beside what is
// being used, so that whoever watches has one place to look at.
import { onScopeDispose, shallowRef, watch, type Ref } from 'vue';

export type Size = Record<'width' | 'height', number>;
export type Spot = Record<'left' | 'top', number>;
export type Box = Spot & Size;

/** Finds what is looked at, for as long as that is there */
export type Look = () => Element | undefined;

export interface Sight {
  /** A little around what is looked at */
  subject: Box;
  /** What it is a part of, and what is open over the app. All of it has to stay in sight */
  around: readonly Box[];
}

/** What is looked at as a whole, where only a part of it is used */
const WHOLE = 'form, [role="tree"], [data-message-id] > *';
/** What is open over the rest of the app, and what will open something as it is pressed */
const OPEN = ':is([role="dialog"], [role="menu"], [role="listbox"])[data-state="open"]';
const OPENS = '[aria-haspopup][aria-expanded="false"]';
/** What tells that something may have moved, beside a change of the page: nothing does of itself */
const MOVES = ['resize', 'scroll', 'transitionend', 'animationend'];

/** Goes with what `subject` finds while that is on its way to its place, and stays where it was once it is gone */
export function useSight(subject: Ref<Look | undefined>): Readonly<Ref<Sight>> {
  const nowhere = { left: 0, top: 0, width: 0, height: 0 };
  const sight = shallowRef<Sight>({ subject: nowhere, around: [] });
  const measure = () => {
    const found = subject.value?.();
    // The card would have to make room as soon as it had come
    if (!subject.value || found?.matches(OPENS)) return;
    const box = found ? boxAround(found) : sight.value.subject;
    const whole = found?.closest(WHOLE);
    const now = { subject: box, around: [whole ? boxAround(whole) : box, ...Array.from(document.querySelectorAll(OPEN), boxAround)] };
    // What is drawn there is itself a part of the page that changes
    if (JSON.stringify(now) !== JSON.stringify(sight.value)) sight.value = now;
  };
  const changes = new MutationObserver(measure);
  watch(subject, () => {
    changes.disconnect();
    if (subject.value) changes.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    measure();
  });
  for (const type of MOVES) window.addEventListener(type, measure, { capture: true, passive: true });
  onScopeDispose(() => {
    changes.disconnect();
    for (const type of MOVES) window.removeEventListener(type, measure, { capture: true });
  });
  return sight;
}

/** A little off what is in it, and no further than the window goes */
function boxAround(element: Element): Box {
  const { x, y, right, bottom } = element.getBoundingClientRect();
  const left = Math.max(4, x - 5);
  const top = Math.max(4, y - 5);
  return { left, top, width: Math.min(innerWidth - 4, right + 5) - left, height: Math.min(innerHeight - 4, bottom + 5) - top };
}

/** Between the card and what it is beside */
const GAP = 12;
/** Between the card and the edges of the window. A press on the header moves the window, and would not reach the card */
const EDGE = 12;
const HEADER = 48;

interface Card {
  size: Size;
  /** Where it is */
  now: Spot;
  /** How far from what is looked at it may be, and stay where it is */
  near: number;
}

/**
 * Where the card goes so that one look takes in both: on a side of what is looked at, or else below or above it, and no
 * further than it has to. It hides nothing that has to stay in sight, or as little as can be
 */
export function besides({ subject, around }: Sight, { size, now, near }: Card): Spot {
  const { width, height } = size;
  const inWindow = ({ left, top }: Spot): Spot => ({
    left: Math.max(EDGE, Math.min(left, innerWidth - EDGE - width)),
    top: Math.max(HEADER, Math.min(top, innerHeight - EDGE - height)),
  });
  const way = ({ left, top }: Spot) => Math.hypot(left - now.left, top - now.top);
  const nearestFirst = (spots: Spot[]) => spots.map(inWindow).sort((a, b) => way(a) - way(b));

  const stays = distance({ ...now, ...size }, subject) <= near ? [inWindow(now)] : [];
  const { left, top } = subject;
  const sides = around.flatMap((box) => [
    { left: box.left + box.width + GAP, top },
    { left: box.left - GAP - width, top },
  ]);
  const belowAndAbove = around.flatMap((box) => [
    { left, top: box.top + box.height + GAP },
    { left, top: box.top - GAP - height },
  ]);
  const hides = (spot: Spot) => around.reduce((sum, box) => sum + overlap({ ...spot, ...size }, box), 0);
  return [...stays, ...nearestFirst(sides), ...nearestFirst(belowAndAbove)].reduce((best, one) => (hides(one) < hides(best) ? one : best));
}

/** How far two boxes reach into each other, across and down. Below zero it is how far they are apart */
function reach(a: Box, b: Box): [across: number, down: number] {
  return [
    Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left),
    Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top),
  ];
}
function overlap(a: Box, b: Box): number {
  const [across, down] = reach(a, b);
  return Math.max(0, across) * Math.max(0, down);
}
function distance(a: Box, b: Box): number {
  const [across, down] = reach(a, b);
  return Math.hypot(Math.min(0, across), Math.min(0, down));
}
