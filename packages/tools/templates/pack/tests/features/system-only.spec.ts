import { expect, it } from 'vitest';
import { startApp } from '@apackdev/tools/testing/harness';

it('says that it is ready', async () => {
  const app = await startApp();
  expect(await app.ask('__FEATURE__', 'status')).toEqual({ ok: true, value: { ready: true } });
});
