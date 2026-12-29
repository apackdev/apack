// What the cleanups of stopped systems are still at. A state's `setup` returns its cleanup, and one that can't do all it
// has to at once, such as end runs whose last rows are still to be written, returns a promise of its end.
//
// **They are heard of where a `setup` runs.** The state runtime calls a cleanup and goes on, whatever that returns. But it
// runs each `setup`, at any depth, in a write unit the bus gives it, so what a `setup` returns passes through here first.

const isPromise = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as { then?: unknown } | null | undefined)?.then === 'function';

export interface Cleanups {
  /**
   * What a write unit of the state runtime returned, to give back to it. A `setup`'s cleanup is heard here from then on,
   * and `over` is called once it has ended. The state runtime reports one that failed
   */
  heard<Returned>(returned: Returned, over: () => void): Returned;
  /** Settles once every cleanup that has begun has ended */
  ended(): Promise<void>;
}

export function createCleanups(): Cleanups {
  const underWay = new Set<Promise<unknown>>();
  return {
    heard(returned, over) {
      if (typeof returned !== 'function') return returned;
      const cleanup = () => {
        let left: unknown;
        try {
          left = (returned as () => unknown)();
        } finally {
          if (!isPromise(left)) over();
        }
        if (!isPromise(left)) return undefined;
        const ending = Promise.resolve(left);
        const hasEnded = () => {
          underWay.delete(ending);
          over();
        };
        underWay.add(ending);
        ending.then(hasEnded, hasEnded);
        return ending;
      };
      return cleanup as typeof returned;
    },
    async ended() {
      await Promise.allSettled(underWay);
    },
  };
}
