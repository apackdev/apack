// The pages that packs ship, kept in step with the packs that run: when the app starts, when a pack changes, and when the
// app's data is replaced.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { takeSystemErrors } from '@apackdev/testing/harness';
import { beforeEach, expect, it, vi } from 'vitest';
import { query, transact, write } from '#features/pages/doors.ts';
import type { PageId } from '#features/pages/entities.ts';
import { views } from '#features/pages/views.ts';
import { folderOf } from '../../_support/folders.ts';
import { answerOf, drawn, refusalOf, startPages } from '../../_support/pages.ts';

/** The folder of the pages of each pack that runs */
const shipping = new Map<string, string | undefined>();
vi.mock(import('@apackdev/sdk/framework'), async (original) => ({ ...(await original()), getShippedDocuments: () => shipping }));
beforeEach(() => shipping.clear());

const idOf = (title: string): PageId => query.withTrashed('Document').where('title', title).ids()[0];
const page = (title: string) => views.byId({ id: idOf(title) })!;

/** The app with a pack that ships these pages, once they are there */
async function installed() {
  const folder = folderOf({ 'guide/index.md': 'All of it', 'guide/start.md': 'Begin here', 'tips.md': 'Some' });
  shipping.set('setup', folder);
  const app = await startPages();
  await expect.poll(drawn).toBe('guide(start) tips');
  return { ...app, folder };
}

it('come when the app starts, and are what the pack ships after it changed', async () => {
  const { send, folder } = await installed();
  fs.writeFileSync(path.join(folder, 'guide/start.md'), 'Begin there');
  fs.rmSync(path.join(folder, 'tips.md'));
  send({ type: 'PACK_CHANGED', packId: 'setup' });
  await expect.poll(drawn).toBe('guide(start)');
  expect(page('start').content).toBe('Begin there');
});

it("go when the pack ships none any more, and stay when it doesn't run", async () => {
  const { send } = await installed();
  shipping.clear();
  shipping.set('other', folderOf({ 'theirs.md': '' }));
  send({ type: 'PACK_CHANGED', packId: 'setup' });
  await expect.poll(drawn).toBe('guide(start) tips theirs');

  shipping.set('setup', undefined);
  send({ type: 'PACK_CHANGED', packId: 'setup' });
  await expect.poll(drawn).toBe('theirs');
});

it('come into data that never had them', async () => {
  const { send } = await installed();
  transact(() => {
    for (const id of [...query('Document').ids(), ...query('PackPages').ids()]) write(id).destroy();
  });
  send({ type: 'DATA_REPLACED' });
  await expect.poll(drawn).toBe('guide(start) tips');
});

it("stay as they are while the pack's folder can't be read, which is said, and those of others come", async () => {
  const { send, folder } = await installed();
  shipping.set('setup', path.join(folder, 'gone'));
  shipping.set('other', folderOf({ 'theirs.md': '' }));
  send({ type: 'PACK_CHANGED', packId: 'other' });
  await expect.poll(drawn).toBe('guide(start) tips theirs');
  expect(takeSystemErrors()).toEqual([expect.objectContaining({ title: "The pages of setup can't be read" })]);
});

it('are had back as the pack ships them: one that was changed, and those that were deleted', async () => {
  const { run, settle } = await installed();
  const id = idOf('start');
  await answerOf(run.save({ id, field: 'content', text: 'Mine', base: 'Begin here' }));
  expect(page('start').isChanged).toBe(true);
  await answerOf(run.resetShipped({ id }));
  expect(page('start')).toMatchObject({ content: 'Begin here', isChanged: false });

  expect(views.deletedOfPacks()).toEqual({ setup: 0 });
  await answerOf(run.trash({ ids: [idOf('guide')] }));
  await answerOf(run.emptyTrash());
  await answerOf(run.trash({ ids: [idOf('tips')] }));
  expect(views.deletedOfPacks()).toEqual({ setup: 3 });
  await answerOf(run.restoreShipped({ pack: 'setup' }));
  await settle();
  expect([drawn(), views.deletedOfPacks()]).toEqual(['tips guide(start)', { setup: 0 }]);

  const mine = await answerOf(run.add({ page: { title: 'Mine' } }));
  expect(await refusalOf(run.resetShipped({ id: mine }))).toMatchObject({ kind: 'not-found' });
});
