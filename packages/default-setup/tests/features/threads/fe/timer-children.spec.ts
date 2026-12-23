// The threads surface clears a flashed chat state on an armed timer, which clears once it fires. A later flash for the
// same thread restarts it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { system, type Clock, type EventsOf } from '@apackdev/state';
import { defectGuard } from '@apackdev/state/testing';
import threadsState from '#features/threads/fe/state.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const fakeClock: Clock = {
  now: () => Date.now(),
  after: (ms, fn) => {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  },
};

function startThreads() {
  const guard = defectGuard();
  const sys = system({ side: 'window', clock: fakeClock, onDefect: guard.onDefect });
  sys.attach({ tell: () => {}, ask: () => () => {}, follow: () => ({ stop: () => {} }) });
  const handle = sys.start('default-setup/threads', threadsState);
  const catalog = sys.child(handle, 'catalog');
  return {
    readCatalog: () => sys.read(catalog)!,
    send: (event: EventsOf<typeof threadsState>) => sys.send(handle, event),
    armedOverrides: () => Object.keys(sys.read(catalog)!.armed.chatStateOverride),
    cleanup: () => {
      guard.assertNone();
      sys.stop();
      guard[Symbol.dispose]();
    },
  };
}

it('drops the chat state timer once the override expires', async () => {
  const ctx = startThreads();
  try {
    ctx.send({ type: 'FLASH_CHAT_STATE', threadId: 'Thread-t1', stateId: 'saved', durationMs: 500 });
    expect(ctx.armedOverrides()).toEqual(['Thread-t1']);

    await vi.advanceTimersByTimeAsync(500);

    expect(ctx.armedOverrides()).toEqual([]);
    expect(ctx.readCatalog().data.chatStateOverrides['Thread-t1']).toBeUndefined();
  } finally {
    ctx.cleanup();
  }
});

it("keeps a thread's later chat state override until its own timer, not the earlier one's", async () => {
  const ctx = startThreads();
  try {
    ctx.send({ type: 'FLASH_CHAT_STATE', threadId: 'Thread-t1', stateId: 'first', durationMs: 500 });
    await vi.advanceTimersByTimeAsync(300);
    ctx.send({ type: 'FLASH_CHAT_STATE', threadId: 'Thread-t1', stateId: 'second', durationMs: 500 });

    await vi.advanceTimersByTimeAsync(300);
    expect(ctx.readCatalog().data.chatStateOverrides['Thread-t1']?.id).toBe('second');

    await vi.advanceTimersByTimeAsync(200);
    expect(ctx.readCatalog().data.chatStateOverrides['Thread-t1']).toBeUndefined();
    expect(ctx.armedOverrides()).toEqual([]);
  } finally {
    ctx.cleanup();
  }
});
