import { expect, it } from 'vitest';
import { startApp } from '@apackdev/tools/testing/harness';

it('shows what was added', async () => {
  const app = await startApp();
  const all = app.watchView('__FEATURE__', 'all');
  expect(await all.next()).toMatchObject({ value: [] });
  expect(await app.ask('__FEATURE__', 'add', { title: 'First' })).toMatchObject({ ok: true });
  expect(await all.next()).toMatchObject({ value: [{ title: 'First' }] });
});

it('adds nothing without a title', async () => {
  const app = await startApp();
  expect(await app.ask('__FEATURE__', 'add', { title: ' ' })).toMatchObject({ ok: false, failure: { kind: 'untitled' } });
});
