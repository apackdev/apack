// The pages a pack ships among the user's own: where they come, what they follow, and how they are had back.
import { describe, expect, it } from 'vitest';
import { query } from '#generated/ears.ts';
import type { PageId } from '#features/pages/entities.ts';
import { pagesIn, type FolderPage } from '#features/pages/folder.ts';
import { applyShipped, resetShipped, restoreShipped } from '#features/pages/pack-pages.ts';
import { views } from '#features/pages/views.ts';
import { answered } from '../../_support/asks.ts';
import { drawn, startPages } from '../../_support/pages.ts';

/** What a pack ships: its files, by path */
const pagesOf = (files: Record<string, string>, pack = 'setup'): FolderPage[] =>
  pagesIn(
    Object.entries(files).map(([path, text]) => ({ path, text })),
    pack,
  ).pages;

const GUIDE = { 'guide/index.md': 'All of it', 'guide/start.md': 'Begin here', 'guide/end.md': 'That is all', 'tips.md': 'Some' };

const idOf = (title: string): PageId => query.of('Document', { includeTrashed: true }).where('title', title).ids()[0];
const page = (title: string) => views.byId({ id: idOf(title) })!;

/** The app with a page of the user's and a pack's pages */
async function installed() {
  const { run } = await startPages();
  await answered(run.add({ page: { title: 'Mine' } }));
  applyShipped('setup', pagesOf(GUIDE));
  return run;
}

describe('the pages of a pack', () => {
  it('come after the user’s own, as the pack has them', async () => {
    await installed();
    expect(drawn()).toBe('Mine guide(end start) tips');
    expect(page('start')).toMatchObject({ content: 'Begin here', isChanged: false });
    expect(page('Mine').isChanged).toBe(false);
  });

  it('stay where the user puts them, and as the user writes them', async () => {
    const run = await installed();
    await answered(run.move({ ids: [idOf('start')], target: idOf('Mine'), position: 'before' }));
    await answered(run.change({ id: idOf('tips'), changes: { favorite: true } }));
    await answered(run.save({ id: idOf('end'), field: 'content', text: 'My end', base: 'That is all' }));
    expect(page('end').isChanged).toBe(true);
    applyShipped(
      'setup',
      pagesOf({ ...GUIDE, 'guide/start.md': 'Begin there', 'guide/end.md': 'The end', 'guide/middle.md': 'New', 'tips.md': 'More' }),
    );
    expect(drawn(), 'a new one comes after the one it is after in the pack').toBe('start Mine guide(end middle) tips');
    expect(['start', 'end', 'middle', 'tips'].map((title) => page(title).content)).toEqual(['Begin there', 'My end', 'New', 'More']);
    expect(page('tips')).toMatchObject({ favorite: true, isChanged: false });
  });

  it('come where the pack has them when they are new in it', async () => {
    await installed();
    applyShipped('setup', pagesOf({ ...GUIDE, 'guide/middle.md': 'New' }));
    expect(drawn()).toBe('Mine guide(end middle start) tips');
  });

  it('go with the pack, but for those the user made their own', async () => {
    const run = await installed();
    await answered(run.save({ id: idOf('start'), field: 'content', text: 'Mine now', base: 'Begin here' }));
    applyShipped('setup', []);
    expect(drawn()).toBe('Mine start');
    applyShipped('setup', []);
    expect(drawn()).toBe('Mine start');
  });

  it('are the pack’s own, whatever another ships', async () => {
    await installed();
    applyShipped('other', pagesOf({ 'tips.md': 'Theirs' }, 'other'));
    expect(drawn()).toBe('Mine guide(end start) tips tips');
    applyShipped('setup', []);
    expect(drawn()).toBe('Mine tips');
    expect(page('tips').content).toBe('Theirs');
  });

  it('are nobody’s edit when nothing changed', async () => {
    await installed();
    const before = query.of('Document').all();
    applyShipped('setup', pagesOf(GUIDE));
    expect(query.of('Document').all()).toEqual(before);
  });
});

describe('a page of a pack', () => {
  it('is put back to what the pack ships, and follows it again', async () => {
    const run = await installed();
    const id = idOf('start');
    await answered(run.save({ id, field: 'content', text: 'Mine now', base: 'Begin here' }));
    await answered(run.save({ id, field: 'title', text: 'My start', base: 'start' }));
    await answered(run.change({ id, changes: { icon: '👋', favorite: true } }));
    const newer = pagesOf({ ...GUIDE, 'guide/start.md': 'Begin there' });
    applyShipped('setup', newer);
    expect(page('My start').content).toBe('Mine now');

    resetShipped(
      'setup',
      newer.find((shipped) => shipped.id === id)!,
    );
    const { title, content, icon, favorite, isChanged } = page('start');
    expect({ title, content, icon, favorite, isChanged }).toEqual({
      title: 'start',
      content: 'Begin there',
      icon: undefined,
      favorite: true,
      isChanged: false,
    });
    applyShipped('setup', pagesOf(GUIDE));
    expect(page('start').content).toBe('Begin here');
  });

  it('follows the pack in the trash too', async () => {
    const run = await installed();
    await answered(run.trash({ ids: [idOf('tips')] }));
    applyShipped('setup', pagesOf({ ...GUIDE, 'tips.md': 'More' }));
    expect(drawn()).toBe('Mine guide(end start)');
    await answered(run.restore({ ids: [idOf('tips')] }));
    expect(page('tips')).toMatchObject({ content: 'More', isChanged: false });
  });

  it('that was deleted stays so, until it is brought back', async () => {
    const run = await installed();
    await answered(run.save({ id: idOf('tips'), field: 'content', text: 'Mine', base: 'Some' }));
    await answered(run.trash({ ids: [idOf('guide')] }));
    await answered(run.emptyTrash());
    await answered(run.trash({ ids: [idOf('tips')] }));
    applyShipped('setup', pagesOf({ ...GUIDE, 'guide/start.md': 'Begin there' }));
    expect(drawn()).toBe('Mine');

    restoreShipped('setup', pagesOf(GUIDE));
    expect(drawn()).toBe('Mine tips guide(end start)');
    expect(page('tips').content, 'one in the trash is as the user left it').toBe('Mine');
    applyShipped('setup', pagesOf({ ...GUIDE, 'guide/start.md': 'Begin there' }));
    expect(page('start').content).toBe('Begin there');
  });
});
