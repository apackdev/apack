import { expect, it } from 'vitest';
import { startApp } from '@apackdev/testing/harness';

it('says that it is ready', async () => {
  const app = await startApp();
  expect(await app.ask('__FEATURE__', { type: 'status' })).toEqual({ ok: true, value: { ready: true } });
});
