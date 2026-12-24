// What a session does when a step after the attach fails: the CDP connection and the app's socket it already holds are
// closed, or the process that asked would never exit.
import { describe, expect, it, vi } from 'vitest';
import { _attachRollback } from '../../../src/testing/engine/index.ts';

describe('a step that fails after the attach', () => {
  /**
   * **A handle left open does not fail, it hangs**: Node keeps running while one is, so the reason reaches
   * stderr and the process never exits — which reads as the verb hanging rather than as a refusal.
   */
  it('closes what was already open in reverse order', async () => {
    const order: string[] = [];
    const closeFirst = vi.fn(() => {
      order.push('first');
    });
    const closeSecond = vi.fn(() => {
      order.push('second');
    });

    await expect(
      _attachRollback(async (deferClose) => {
        deferClose(closeFirst);
        deferClose(closeSecond);
        throw new Error('refused');
      }),
    ).rejects.toThrow('refused');

    expect(closeFirst).toHaveBeenCalledOnce();
    expect(closeSecond).toHaveBeenCalledOnce();
    expect(order).toEqual(['second', 'first']);
  });

  it('leaves it open when the work succeeds', async () => {
    const close = vi.fn();

    expect(
      await _attachRollback(async (deferClose) => {
        deferClose(close);
        return 'the session';
      }),
    ).toBe('the session');

    expect(close).not.toHaveBeenCalled();
  });

  /**
   * The caller needs the reason it failed, not a reason about tidying up.
   *
   * `close` here is a socket and a CDP connection, and either can throw on one that has already gone — so
   * this is the ordinary case rather than an exotic one, and letting it through would hand back an error
   * about closing in place of the refusal this function exists to deliver.
   */
  it('reports what failed rather than what the cleanup did', async () => {
    const close = vi.fn(() => {
      throw new Error('and the close threw too');
    });

    await expect(
      _attachRollback(async (deferClose) => {
        deferClose(close);
        throw new Error('the token was refused');
      }),
    ).rejects.toThrow('the token was refused');
    expect(close, 'and it still tried to close').toHaveBeenCalled();
  });
});
