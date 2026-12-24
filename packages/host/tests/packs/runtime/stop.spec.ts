// The packs' end: each is told at once, those that answer with a promise are waited for, and one that fails holds up no other
import './test-host.ts';
import { onLog } from '@apackdev/sdk/logger';
import { expect, it, onTestFinished } from 'vitest';
import { shutDownPacks } from '../../../src/packs/runtime/stop.ts';

it('tells every pack at once, and is over once each of them has ended', async () => {
  const errors: string[] = [];
  onTestFinished(onLog(({ level, message }) => void (level === 'error' && errors.push(message))));
  const calls: string[] = [];
  const saved = Promise.withResolvers<void>();
  const ending = shutDownPacks([
    {
      async onShutdown() {
        calls.push('one begins');
        await saved.promise;
        calls.push('one has ended');
      },
    },
    { onShutdown: () => Promise.reject(new Error('boom')) },
    {
      onShutdown() {
        throw new Error('boom');
      },
    },
    { onInit: () => void calls.push('is not run') },
    undefined,
    { onShutdown: () => void calls.push('the last is told') },
  ]).then(() => calls.push('all have ended'));

  expect(calls).toEqual(['one begins', 'the last is told']);
  await new Promise((resolve) => setImmediate(resolve));
  saved.resolve();
  await ending;
  expect(calls).toEqual(['one begins', 'the last is told', 'one has ended', 'all have ended']);
  expect(errors).toEqual(['A pack failed as it stopped', 'A pack failed as it stopped']);
});
