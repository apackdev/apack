import { createNativePackTestRegistry } from '@apackdev/host/testing';
// A registry's shutdown hooks: the ones each pack declares (boot.onShutdown), keyed by pack id, and the app's
import { afterEach, describe, expect, it, vi } from 'vitest';

const { registerShutdownHook, removeShutdownHooksForKey, runShutdownHooks, runShutdownHooksForKey } = createNativePackTestRegistry();

afterEach(() => {
  for (const key of ['_global', 'pack-a', 'pack-b']) removeShutdownHooksForKey(key);
  vi.restoreAllMocks();
});

describe('shutdown hooks', () => {
  it('runShutdownHooks calls every registered hook', () => {
    const calls: string[] = [];
    registerShutdownHook(() => void calls.push('global'));
    registerShutdownHook(() => void calls.push('pack-a'), 'pack-a');

    runShutdownHooks();

    expect(calls).toEqual(['global', 'pack-a']);
  });

  it('keeps running the other hooks when one throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls: string[] = [];
    registerShutdownHook(() => {
      throw new Error('boom');
    });
    registerShutdownHook(() => void calls.push('after-error'));

    runShutdownHooks();

    expect(calls).toEqual(['after-error']);
  });

  it.each([
    ['runShutdownHooks', runShutdownHooks],
    ['runShutdownHooksForKey', () => runShutdownHooksForKey('pack-a')],
  ])('%s calls them all at once, and settles when the ones that returned a promise have ended', async (_name, run) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls: string[] = [];
    const written = Promise.withResolvers<void>();
    registerShutdownHook(async () => {
      calls.push('one begins');
      await written.promise;
      calls.push('one has ended');
    }, 'pack-a');
    registerShutdownHook(() => Promise.reject(new Error('boom')), 'pack-a');
    registerShutdownHook(() => void calls.push('the last is called'), 'pack-a');

    const ran = run().then(() => calls.push('all have ended'));
    expect(calls).toEqual(['one begins', 'the last is called']);
    await new Promise((resolve) => setImmediate(resolve));
    written.resolve();
    await ran;

    expect(calls).toEqual(['one begins', 'the last is called', 'one has ended', 'all have ended']);
    expect(console.error).toHaveBeenCalledExactlyOnceWith('[shutdown]', new Error('boom'));
  });

  it("runShutdownHooksForKey runs and drops only that pack's hooks", () => {
    const calls: string[] = [];
    registerShutdownHook(() => void calls.push('a'), 'pack-a');
    registerShutdownHook(() => void calls.push('b'), 'pack-b');

    runShutdownHooksForKey('pack-a');
    runShutdownHooksForKey('pack-a');
    expect(calls).toEqual(['a']);

    removeShutdownHooksForKey('pack-b');
    runShutdownHooks();
    expect(calls).toEqual(['a']);
  });
});
