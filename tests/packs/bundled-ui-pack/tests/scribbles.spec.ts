// The feature as its page uses it: asked by name, and followed as it changes. Nothing is built for it.
import { startApp } from '@apackdev/testing/harness';
import { expect, it } from 'vitest';
import { ask } from '#generated/events.ts';
import { settingsOf } from '#generated/settings.ts';

async function scribble(title: string) {
  const added = await ask('scribbles', 'add');
  if (!added.ok) throw new Error(added.failure.message);
  await ask('scribbles', 'save', { id: added.value, changes: { title } });
  return added.value;
}

it('shows what is written as it is saved', async () => {
  const app = await startApp();
  const id = await scribble('Milk');
  const open = app.watchView('scribbles', 'byId', { id });
  expect(await open.next()).toMatchObject({ value: { title: 'Milk', body: '' } });
  await ask('scribbles', 'save', { id, changes: { body: 'Two litres' } });
  expect(await open.next()).toMatchObject({ value: { title: 'Milk', body: 'Two litres' } });
  await ask('scribbles', 'remove', { id });
  expect(await open.next()).toMatchObject({ value: null });
});

it('lists them in the order the user chose', async () => {
  const app = await startApp();
  await scribble('Bread');
  await scribble('Apples');
  settingsOf('scribbles').set({ path: ['order'], value: 'title' });
  expect(await app.watchView('scribbles', 'all').next()).toMatchObject({ value: [{ title: 'Apples' }, { title: 'Bread' }] });
});

it('says why it saves nothing', async () => {
  await startApp();
  const id = await scribble('Milk');
  expect(await ask('scribbles', 'save', { id, changes: { title: ' ' } })).toMatchObject({ ok: false, failure: { kind: 'untitled' } });
  await ask('scribbles', 'remove', { id });
  expect(await ask('scribbles', 'save', { id, changes: { title: 'Bread' } })).toMatchObject({ ok: false, failure: { kind: 'not-found' } });
});
