// The time that a tour takes. It stands still while the tour is paused, and what is left of it until the next caption is
// skipped once somebody goes on.
import { readonly, ref, type Ref } from 'vue';

/** What is seen to move meanwhile */
export interface Movement {
  element: Element;
  frames: Keyframe[];
  easing?: string;
}

export interface Clock {
  readonly isPaused: Readonly<Ref<boolean>>;
  /** Settles once that many milliseconds of the tour have gone by, in which `movement` is made */
  pass(duration: number, movement?: Movement): Promise<void>;
  /** Stops the time, or lets it go on */
  toggle(): void;
  /** Skips what is left until `slowDown` */
  skip(): void;
  slowDown(): void;
}

/** A clock that ends with the tour: whoever waits for it is then thrown out of what they do */
export function createClock(over: AbortSignal): Clock {
  const running = new Set<Animation>();
  const isPaused = ref(false);
  let isSkipping = false;

  over.addEventListener('abort', () => {
    for (const animation of running) animation.cancel();
  });

  return {
    isPaused: readonly(isPaused),

    async pass(duration, movement) {
      over.throwIfAborted();
      if (isSkipping) return;
      const { element = null, frames = [], easing } = movement ?? {};
      const animation = new Animation(new KeyframeEffect(element, frames, { duration, easing }));
      running.add(animation);
      if (isPaused.value) animation.pause();
      else animation.play();
      try {
        await animation.finished;
      } finally {
        running.delete(animation);
      }
    },

    toggle() {
      isPaused.value = !isPaused.value;
      for (const animation of running) {
        if (isPaused.value) animation.pause();
        else animation.play();
      }
    },

    skip() {
      isPaused.value = false;
      isSkipping = true;
      for (const animation of running) animation.finish();
    },

    slowDown() {
      isSkipping = false;
    },
  };
}
