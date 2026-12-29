// The pages that packs ship, kept in step with the packs that run: when the app starts, when a pack changes, and when the
// app's data is replaced.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { definePack } from '@apackdev/sdk/define';
import { registerPack, startApp, takeSystemErrors, unregisterPack } from '@apackdev/tools/testing/harness';
import { afterEach, expect, it } from 'vitest';
import { destroy, query, transact } from '#generated/ears.ts';
import type { PageId } from '#features/pages/entities.ts';
import { followPacks } from '#features/pages/pack-pages.ts';
import { views } from '#features/pages/views.ts';
import { folderOf } from '../../_support/folders.ts';
import { answered, refused } from '../../_support/asks.ts';
import { drawn, startPages } from '../../_support/pages.ts';

const running = new Set<string>();
/** Has a pack run, with the pages in a folder, or with none */
function ship(id: string, folder?: string) {
  stop(id);
  const pack = { id, name: id, features: {} };
  if (folder) registerPack(definePack({ ...pack, documents: `./${path.basename(folder)}` }), { packDir: path.dirname(folder) });
  else registerPack(definePack(pack));
  running.add(id);
}
function stop(id: string) {
  if (running.delete(id)) unregisterPack(id);
}
afterEach(() => running.forEach(stop));

const idOf = (title: string): PageId => query.of('Document', { includeTrashed: true }).where('title', title).ids()[0];
const page = (title: string) => views.byId({ id: idOf(title) })!;

/** The app with a pack that ships these pages, once they are there */
async function installed() {
  const folder = folderOf({ 'guide/index.md': 'All of it', 'guide/start.md': 'Begin here', 'tips.md': 'Some' });
  ship('setup', folder);
  const app = await startPages();
  await expect.poll(drawn).toBe('guide(start) tips');
  return { ...app, folder };
}

it('welcome whoever opens the app for the first time', async () => {
  const app = await startApp({ systems: ['pages'] });
  await app.connect();
  await expect.poll(drawn).toBe('Welcome to apack');
  expect(page('Welcome to apack')).toMatchObject({ icon: '👋', isChanged: false });
});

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
  stop('setup');
  ship('other', folderOf({ 'theirs.md': '' }));
  send({ type: 'PACK_CHANGED', packId: 'setup' });
  await expect.poll(drawn).toBe('guide(start) tips theirs');

  ship('setup');
  send({ type: 'PACK_CHANGED', packId: 'setup' });
  await expect.poll(drawn).toBe('theirs');
});

it('come into data that never had them', async () => {
  const { send } = await installed();
  transact(() => {
    for (const id of query.ofTypes(['Document', 'PackPages']).ids()) destroy(id);
  });
  send({ type: 'DATA_REPLACED', by: 'restore' });
  // This pack's own too, which these specs leave out otherwise
  await expect.poll(drawn).toBe('Welcome to apack guide(start) tips');
});

it('stay as they are after a reading that was given up, for packs that changed again while it went on', async () => {
  const { folder } = await installed();
  fs.writeFileSync(path.join(folder, 'tips.md'), 'Read too late');
  await followPacks(AbortSignal.abort());
  expect(page('tips').content).toBe('Some');
});

it("stay as they are while the pack's folder can't be read, which is said, and those of others come", async () => {
  const { send, folder } = await installed();
  ship('setup', path.join(folder, 'gone'));
  ship('other', folderOf({ 'theirs.md': '' }));
  send({ type: 'PACK_CHANGED', packId: 'other' });
  await expect.poll(drawn).toBe('guide(start) tips theirs');
  expect(takeSystemErrors()).toEqual([expect.objectContaining({ title: "Couldn't load the pages of the pack “setup”" })]);
});

it('are had back as the pack ships them: one that was changed, and those that were deleted', async () => {
  const { run, settle } = await installed();
  const id = idOf('start');
  await answered(run.save({ id, field: 'content', text: 'Mine', base: 'Begin here' }));
  expect(page('start').isChanged).toBe(true);
  await answered(run.resetShipped({ id }));
  expect(page('start')).toMatchObject({ content: 'Begin here', isChanged: false });

  expect(views.deletedOfPacks().setup).toBe(0);
  await answered(run.trash({ ids: [idOf('guide')] }));
  await answered(run.emptyTrash());
  await answered(run.trash({ ids: [idOf('tips')] }));
  expect(views.deletedOfPacks().setup).toBe(3);
  await answered(run.restoreShipped({ pack: 'setup' }));
  await settle();
  expect([drawn(), views.deletedOfPacks().setup]).toEqual(['tips guide(start)', 0]);

  const mine = await answered(run.add({ page: { title: 'Mine' } }));
  expect(await refused(run.resetShipped({ id: mine }))).toMatchObject({ kind: 'not-found' });
});
