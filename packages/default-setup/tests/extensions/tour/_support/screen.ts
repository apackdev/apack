// What a tour is made of and jsdom has none of: movements, which take their time as a spec lets it go by, and what is seen
// and where.
import { vi } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';

interface Effect {
  element: Element | null;
  frames: Keyframe[];
  duration: number;
}

/** A browser's `Animation` whose time is the spec's */
class HeldAnimation {
  static readonly all = new Set<HeldAnimation>();
  readonly #ended = Promise.withResolvers<void>();
  readonly finished = this.#ended.promise;
  readonly effect: Effect;
  left: number;
  isPlaying = false;

  constructor(effect: Effect) {
    this.effect = effect;
    this.left = effect.duration;
    HeldAnimation.all.add(this);
  }
  play() {
    this.isPlaying = true;
  }
  pause() {
    this.isPlaying = false;
  }
  finish() {
    HeldAnimation.all.delete(this);
    this.#ended.resolve();
  }
  cancel() {
    HeldAnimation.all.delete(this);
    this.#ended.reject(new DOMException('The movement was cancelled', 'AbortError'));
  }
}

/** Fills in what is missing, for as long as `vi.unstubAllGlobals()` isn't called */
export function fillInScreen(): void {
  HeldAnimation.all.clear();
  vi.stubGlobal('Animation', HeldAnimation);
  vi.stubGlobal(
    'KeyframeEffect',
    class implements Effect {
      duration: number;
      constructor(
        readonly element: Element | null,
        readonly frames: Keyframe[],
        options: { duration: number },
      ) {
        this.duration = options.duration;
      }
    },
  );
  Object.assign(Element.prototype, {
    animate() {},
    scrollIntoView() {},
    checkVisibility(this: Element) {
      return !this.closest('[hidden]');
    },
  });
}

/** What moves now, and how long it still will */
export const moving = () => [...HeldAnimation.all].map(({ effect: { element, frames }, left }) => ({ element, frames, left }));

/** Lets that many milliseconds of the tour go by, in which one thing may follow on another */
export async function pass(ms: number): Promise<void> {
  await settle();
  for (let left = ms; left > 0;) {
    const playing = [...HeldAnimation.all].filter(({ isPlaying }) => isPlaying);
    const step = Math.min(left, ...playing.map((one) => one.left));
    for (const one of playing) {
      one.left -= step;
      if (one.left <= 0) one.finish();
    }
    left -= step;
    await settle();
  }
}

/** Puts something at a place of the window */
export function place<Placed extends Element>(element: Placed, x: number, y: number, width: number, height: number): Placed {
  element.getBoundingClientRect = () => new DOMRect(x, y, width, height);
  return element;
}

/** Draws something on the page */
export function draw(html: string): HTMLElement {
  document.body.insertAdjacentHTML('beforeend', html);
  return document.body.lastElementChild as HTMLElement;
}
