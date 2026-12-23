// Reading a surface's state with types: the half of a surface's contract that isn't events. `#generated/fe` generates
// the readers from the contracts the pack declares.
import { describe, expect, it } from 'vitest';
import { readSurfaceState, useSurfaceState } from '#generated/fe.ts';

describe('typed reads of a surface state', () => {
  it("types a read from the surface's published state, which this pack's frontend always has", () => {
    // Never called: tsc checks these lines when it runs over the pack's tests
    const reads = () => {
      const memos = useSurfaceState('memos', (s) => s.memos);
      const counted: number = memos.value.length;

      // @ts-expect-error `highlighted` is on the contract; `nonsense` is not
      readSurfaceState('memos', (s) => s.nonsense);
      // @ts-expect-error no surface of this pack has that name
      readSurfaceState('library', (s) => s);

      return counted;
    };
    expect(reads).toBeTypeOf('function');
  });
});
