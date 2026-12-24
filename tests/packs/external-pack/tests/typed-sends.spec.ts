// What the sends `#generated/events` generates take: this pack's own features by feature id, the app's as `host/<feature>`,
// and for each the events it declares.
import { describe, expect, it } from 'vitest';
import { startApp } from '@apackdev/tools/testing/harness';
import { tell } from '#generated/events.ts';

describe('typed sends to systems', () => {
  it('reaches its own system by feature id', async () => {
    const app = await startApp({ systems: ['memos'] });
    await app.connect();

    tell('memos', { type: 'ADD_MEMO', text: 'typed' });

    expect(await app.nextEmit('memos', 'MEMO_ADDED')).toMatchObject({ memo: { text: 'typed' } });
  });

  it('takes the systems and events that are declared, and refuses the rest at compile time', () => {
    // Never called: tsc checks these lines when it runs over the pack's tests
    const sends = () => {
      tell('host/bus', { type: 'PACK_CHANGED', packId: 'e2e-fixture' });
      // @ts-expect-error the app's systems declare what they take from a pack, as a pack's do
      tell('host/bus', { type: 'ADD_MEMO', text: 'x' });
      // @ts-expect-error no feature of this pack has that id
      tell('library', { type: 'ADD_MEMO', text: 'x' });
      // @ts-expect-error ADD_MEMO needs its text
      tell('memos', { type: 'ADD_MEMO' });
      // @ts-expect-error pack code names its own features by feature id
      tell('e2e-fixture/memos', { type: 'ADD_MEMO', text: 'x' });
    };
    expect(sends).toBeTypeOf('function');
  });
});
