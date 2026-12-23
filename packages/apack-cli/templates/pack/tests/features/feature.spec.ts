import { expect, it } from 'vitest';
import { startApp } from '@apackdev/testing/harness';

it('shows what was added', async () => {
  const app = await startApp();
  const all = app.watchView('__FEATURE__', 'all');
  expect(await all.next()).toMatchObject({ result: [] });
  expect(await app.ask('__FEATURE__', { type: 'add', title: 'First' })).toMatchObject({ ok: true });
  expect(await all.next()).toMatchObject({ result: [{ title: 'First' }] });
});

it('adds nothing without a title', async () => {
  const app = await startApp();
  expect(await app.ask('__FEATURE__', { type: 'add', title: ' ' })).toMatchObject({ ok: false, failure: { kind: 'untitled' } });
});
