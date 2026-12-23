// What the cleanups of stopped systems are still at. A state's `setup` returns its cleanup, and one that can't do all it
// has to at once, such as end runs whose last rows are still to be written, returns a promise of its end.
//
// **They are heard of where a `setup` runs.** The state runtime calls a cleanup and goes on, whatever that returns. But it
// runs each `setup`, at any depth, in a write unit the bus gives it, so what a `setup` returns passes through here first.
import type { Transact } from '@apackdev/state';

const isPromise = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as { then?: unknown } | null | undefined)?.then === 'function';

export interface Cleanups {
  /** `transact` for the state runtime, which has the cleanups of the states it runs heard here */
  heardIn(transact: Transact): Transact;
  /** Settles once every cleanup that has begun has ended. The state runtime reports one that failed */
  ended(): Promise<void>;
}

export function createCleanups(): Cleanups {
  const underWay = new Set<Promise<unknown>>();
  const heard = (cleanup: () => unknown) => () => {
    const left = cleanup();
    if (!isPromise(left)) return undefined;
    const ending = Promise.resolve(left);
    const over = () => void underWay.delete(ending);
    underWay.add(ending);
    ending.then(over, over);
    return ending;
  };
  return {
    heardIn: (transact) => (unit) => {
      const returned = transact(unit);
      return typeof returned === 'function' ? (heard(returned as () => unknown) as typeof returned) : returned;
    },
    async ended() {
      await Promise.allSettled(underWay);
    },
  };
}
