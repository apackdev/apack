// The API prints each log event once, whether it comes from @apackdev/sdk/events, an error report or a console call,
// and every one of them reaches the log event stream
import { createLogger, reportError } from '@apackdev/sdk/events';
import { expect, it, vi } from 'vitest';
import { startApp } from '../../src/runtime/index.ts';
import { rootEvents } from '../../src/transport/emitter.ts';
import { useDataDir } from '../_support/data-dir.ts';

useDataDir('log-capture');

it('prints each log event once, and emits one event per entry', async () => {
  // The app prints with the methods the console has when it starts
  const printed = (['log', 'debug', 'warn', 'error'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
  const app = await startApp();
  for (const spy of printed) spy.mockClear();
  const logged: Array<{ level: string; message: string; source?: string }> = [];
  const stop = rootEvents.onLog((event) => {
    logged.push(event);
  });

  createLogger('spec').info('from the logger', { id: 1 });
  console.warn('from the console', 2);
  console.log('logged');
  reportError({ error: new Error('boom'), source: 'spec' });
  stop();
  const [log, debug, warn, error] = printed.map((spy) => spy.mock.calls.length);
  await app.stop();
  vi.restoreAllMocks();

  expect({ log, warn, error, debug }).toEqual({ log: 2, warn: 1, error: 1, debug: 0 });
  expect(logged.map(({ level, message, source }) => ({ level, message, source }))).toEqual([
    { level: 'info', message: 'from the logger', source: 'spec' },
    { level: 'warn', message: 'from the console 2', source: undefined },
    { level: 'info', message: 'logged', source: undefined },
    { level: 'error', message: 'boom', source: 'spec' },
  ]);
});
