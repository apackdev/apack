// The hand that uses the app while a person watches: a pointer that can be followed, and letters that come one by one. What
// it presses hears of it as of a mouse or of keys, and nothing in the app knows of a tour.
import { ref, type Ref } from 'vue';
import { giveFocus } from '@apackdev/ui/composables/keepFocus';
import type { Clock } from './clock.ts';
import { appears, type Find } from './find.ts';
import type { Look } from './place.ts';

/** How long the pointer is on its way: longer where it goes far, but never longer than this */
const GLIDE_MS = 650;
const LETTER_MS = 25;
/** From when it is seen to press until something comes of it, and then until it goes on */
const PRESS_MS = 150;
const REST_MS = 350;

/** What a person may be going to write in or press next, which takes the focus as they press it */
const TAKES_FOCUS = 'button, a[href], input, textarea, select, [tabindex], [contenteditable="true"]';

export interface Point {
  x: number;
  y: number;
}

export interface Hand {
  /** Where the pointer is */
  readonly at: Readonly<Ref<Point>>;
  /** Begins on what the person has just pressed */
  takeOver(from: Element): void;
  /** Takes the pointer to something */
  pointAt(find: Find): Promise<void>;
  /** Takes the pointer to something and presses it */
  press(find: Find): Promise<void>;
  /** Writes where the focus is */
  type(text: string): Promise<void>;
  /** Presses keys where the focus is, as a keyboard says which */
  strike(keys: KeyboardEventInit): Promise<void>;
}

interface HandParts {
  clock: Clock;
  over: AbortSignal;
  /** What a person looks at, which is what the hand uses once it is on its way there */
  subject: Ref<Look | undefined>;
  /** What is drawn of it: the pointer, and the ring where it presses */
  pointer: Readonly<Ref<Element | null>>;
  ripple: Readonly<Ref<Element | null>>;
}

export function createHand({ clock, over, subject, pointer, ripple }: HandParts): Hand {
  const at = ref<Point>({ x: 0, y: 0 });

  /** Follows something until the pointer is on it: it may move while the pointer is on its way */
  async function pointAt(find: Find): Promise<void> {
    for (;;) {
      const target = await appears(find, over);
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      subject.value = only(target);
      const from = at.value;
      const to = whereOn(target);
      const distance = Math.hypot(to.x - from.x, to.y - from.y);
      if (distance < 2) return;
      at.value = to;
      const frames = [from, to].map(({ x, y }) => ({ translate: `${x}px ${y}px` }));
      await clock.pass(Math.min(GLIDE_MS, 150 + distance), { element: pointer.value!, frames, easing: 'ease-in-out' });
    }
  }

  return {
    at,
    takeOver(from) {
      at.value = whereOn(from);
      subject.value = only(from);
    },
    pointAt,
    async press(find) {
      await pointAt(find);
      ripple.value!.animate(
        [
          { opacity: 1, scale: 0.3 },
          { opacity: 0, scale: 1.3 },
        ],
        { duration: 500, easing: 'ease-out' },
      );
      await clock.pass(PRESS_MS);
      pressOn(await appears(find, over));
      await clock.pass(REST_MS);
    },
    async type(text) {
      subject.value = FOCUSED;
      for (const letter of text) {
        document.execCommand('insertText', false, letter);
        await clock.pass(LETTER_MS);
      }
    },
    async strike(keys) {
      // Which may open something that takes the focus
      subject.value = FOCUSED;
      const target = document.activeElement!;
      const press = { ...keys, bubbles: true, cancelable: true, composed: true };
      target.dispatchEvent(new KeyboardEvent('keydown', press));
      target.dispatchEvent(new KeyboardEvent('keyup', press));
      await clock.pass(REST_MS);
    },
  };
}

/** What has the focus. Where nothing does, the page is said to have it */
const FOCUSED: Look = () => (document.activeElement === document.body ? undefined : (document.activeElement ?? undefined));
/** This one, and no other that has its name once it is gone */
const only =
  (element: Element): Look =>
  () =>
    element.isConnected ? element : undefined;

/** The middle of something, or of the words that a wide row or field begins with */
function whereOn(element: Element): Point {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x: x + Math.min(width / 2, 120), y: y + height / 2 };
}

/** Has something hear a press, and gives it the focus unless it wants that to stay where it is */
function pressOn(target: HTMLElement): void {
  const { x: clientX, y: clientY } = whereOn(target);
  const press = { bubbles: true, cancelable: true, composed: true, detail: 1, clientX, clientY };
  const pointer = { ...press, pointerId: 1, pointerType: 'mouse', isPrimary: true };
  target.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, buttons: 1 }));
  if (target.dispatchEvent(new MouseEvent('mousedown', { ...press, buttons: 1 }))) {
    const focused = target.closest<HTMLElement>(TAKES_FOCUS);
    // As a mouse gives it: without the ring that shows whoever uses the keys where they are
    if (focused) giveFocus(focused, { isShown: false });
  }
  target.dispatchEvent(new PointerEvent('pointerup', pointer));
  target.dispatchEvent(new MouseEvent('mouseup', press));
  target.dispatchEvent(new PointerEvent('click', pointer));
}
