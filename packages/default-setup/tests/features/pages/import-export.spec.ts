// Pages out to a folder and in again, through the commands: what is the same then, and what an import does to pages that
// are here already.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { create, query } from '#generated/ears.ts';
import type { PageId } from '#features/pages/entities.ts';
import { filesIn, folderOf } from '../../_support/folders.ts';
import { answered, refused } from '../../_support/asks.ts';
import { drawn, startPages } from '../../_support/pages.ts';

/** All that is stored of the pages but when it was, by title */
const stored = () =>
  Object.fromEntries(
    query('Document')
      .orderBy('title')
      .pickAll()
      .map(({ createdAt: _made, updatedAt: _changed, seenAt: _seen, shortCode: _code, ...page }) => [page.title, page]),
  );

const EXAMPLE = {
  'plans/index.md': '---\nid: Document-plans\ntitle: Plans\norder: 1\n---\n\nAll of them\n',
  'plans/now.md': '---\nid: Document-now\ntitle: Now\norder: 1\n---\n\nThis week\n',
  'plans/later.md': '---\nid: Document-later\ntitle: Later\norder: 2\n---\n',
  'ideas.md': '---\nid: Document-ideas\ntitle: Ideas\norder: 2\n---\n',
};

describe('an export', () => {
  it('gives every page back as it was, in an app that has none', async () => {
    const { run } = await startPages();
    const disk = folderOf({ 'cake.md': 'cake' });
    const home = await answered(run.add({ page: { title: 'Home', icon: '👋', tags: ['a, b'], favorite: true, content: 'One\n\nTwo\n' } }));
    const list = await answered(run.add({ page: { title: 'List', type: 'tasklist' }, target: home, position: 'inside' }));
    await answered(run.add({ page: { title: 'Done', completed: true }, target: list, position: 'inside' }));
    await answered(run.add({ page: { title: 'Open', completed: false }, target: list, position: 'inside' }));
    await answered(run.change({ id: list, changes: { hideCompleted: true } }));
    await answered(run.add({ page: { title: 'review', type: 'command', description: 'Looks at a change', content: 'Read $ARGUMENTS' } }));
    await answered(run.linkFolder({ directory: disk }));
    await answered(run.add({ page: { title: 'Before', content: `[home](apack-ref://page/${home})` }, target: home, position: 'before' }));
    const [before, order] = [stored(), drawn()];

    const into = folderOf();
    const { directory, ...written } = await answered(run.exportPages({ into }));
    expect(written).toEqual({ pages: 7, pictures: 0, problems: [] });
    expect(path.dirname(directory)).toBe(into);
    await answered(run.trash({ ids: query('Document').ids() }));
    await answered(run.emptyTrash());
    expect(await answered(run.importPages({ from: directory }))).toEqual({ added: 7, changed: 0, same: 0, pictures: 0, problems: [] });
    expect([stored(), drawn()]).toEqual([before, order]);
    expect(filesIn(disk), 'a folder on disk is where it was, and not in the export').toEqual({ 'cake.md': 'cake' });
    expect(Object.keys(filesIn(directory))).toHaveLength(7);
  });

  it('holds the pages asked for, each with what is under it', async () => {
    const { run } = await startPages();
    await answered(run.importPages({ from: folderOf(EXAMPLE) }));
    const [plans, now, ideas] = ['plans', 'now', 'ideas'].map((name) => `Document-${name}` as PageId);
    const { directory } = await answered(run.exportPages({ ids: [now, plans], into: folderOf() }));
    expect(Object.keys(filesIn(directory))).toEqual(['Plans/Later.md', 'Plans/Now.md', 'Plans/index.md']);

    await answered(run.trash({ ids: [ideas] }));
    expect(await refused(run.exportPages({ ids: [ideas], into: folderOf() }))).toMatchObject({ kind: 'not-found' });
    expect((await answered(run.exportPages({ into: folderOf() }))).pages, 'nothing of the trash').toBe(3);
  });

  it('says that there is no folder to write to', async () => {
    const { run } = await startPages();
    const into = path.join(folderOf(), 'none');
    expect(await refused(run.exportPages({ into }))).toMatchObject({ kind: 'not-found', message: `The folder “${into}” doesn't exist` });
  });
});

describe('an import', () => {
  it('puts what is new where it is asked to, as the folder has it', async () => {
    const { run } = await startPages();
    const home = await answered(run.add({ page: { title: 'Home' } }));
    await answered(run.add({ page: { title: 'End' } }));
    const from = folderOf(EXAMPLE);
    expect(await answered(run.importPages({ from, target: home, position: 'after' }))).toMatchObject({ added: 4 });
    expect(drawn()).toBe('Home Plans(Now Later) Ideas End');
  });

  it('writes nothing when that is no place for pages', async () => {
    const { run } = await startPages();
    const id = await answered(run.linkFolder({ directory: folderOf() }));
    expect(await refused(run.importPages({ from: folderOf(EXAMPLE), target: id, position: 'inside' }))).toMatchObject({
      kind: 'invalid',
    });
    expect(query('Document').count()).toBe(1);
  });

  it('changes a page that is here already to what its file says, and leaves the rest of it', async () => {
    const { run } = await startPages();
    const from = folderOf(EXAMPLE);
    await answered(run.importPages({ from }));
    const plans = 'Document-plans' as PageId;
    await answered(run.change({ id: plans, changes: { favorite: true, icon: '🗺️' } }));
    const before = query.ids(plans).pickOne()!;
    expect(await answered(run.importPages({ from })), 'the same folder again').toMatchObject({ added: 0, changed: 0, same: 4 });
    expect(query.ids(plans).pickOne()).toEqual(before);

    fs.writeFileSync(path.join(from, 'plans/index.md'), '---\nid: Document-plans\ntitle: All plans\n---\n\nNone left\n');
    fs.writeFileSync(path.join(from, 'more.md'), 'New here');
    expect(await answered(run.importPages({ from }))).toMatchObject({ added: 1, changed: 1, same: 3 });
    expect(query.ids(plans).pickOne()).toMatchObject({ title: 'All plans', content: 'None left', favorite: true, icon: '🗺️' });
    expect(drawn()).toBe('All plans(Now Later) Ideas more');
  });

  it('brings a page back from the trash, and puts one under the page its folder has it under', async () => {
    const { run } = await startPages();
    const from = folderOf(EXAMPLE);
    await answered(run.importPages({ from }));
    const [plans, now, later, ideas] = ['plans', 'now', 'later', 'ideas'].map((name) => `Document-${name}` as PageId);
    await answered(run.move({ ids: [now], target: ideas, position: 'inside' }));
    await answered(run.move({ ids: [plans], target: ideas, position: 'after' }));
    await answered(run.trash({ ids: [later] }));
    expect(await answered(run.importPages({ from }))).toMatchObject({ added: 0, changed: 1, same: 3 });
    expect(drawn(), 'and leaves those at its top where they are').toBe('Ideas Plans(Now Later)');
  });

  it('never puts a page under one that is under it here', async () => {
    const { run } = await startPages();
    const from = folderOf(EXAMPLE);
    await answered(run.importPages({ from }));
    const [plans, now] = ['plans', 'now'].map((name) => `Document-${name}` as PageId);
    await answered(run.move({ ids: [now], position: 'inside' }));
    await answered(run.move({ ids: [plans], target: now, position: 'inside' }));
    await answered(run.importPages({ from }));
    expect(drawn()).toBe('Ideas Now(Plans(Later))');

    // Both come back from the trash at once here, and the folder has them the other way round
    await answered(run.trash({ ids: [now] }));
    await answered(run.importPages({ from }));
    expect(drawn()).toBe('Ideas Now(Plans(Later))');
  });

  it('leaves a page with others under it a page, whatever its file says', async () => {
    const { run } = await startPages();
    await answered(run.importPages({ from: folderOf(EXAMPLE) }));
    const disk = folderOf();
    const from = folderOf({
      'plans.md': `---\nid: Document-plans\ntitle: Plans\npath: ${disk}\n---\n`,
      'files/index.md': `---\nid: Document-files\ntitle: Files\npath: ${disk}\n---\n`,
      'files/note.md': 'beside it, since only files go into it',
    });
    await answered(run.importPages({ from }));
    expect(drawn()).toBe('Plans(Now Later) Ideas Files note');
    expect(stored().Files.path).toBe(disk);
    expect(stored().Plans.path).toBeUndefined();
  });

  it('is one unit: a page that can not be made leaves none', async () => {
    const { run } = await startPages();
    create('Document', { title: 'Home' });
    const from = folderOf(EXAMPLE);
    expect(await refused(run.importPages({ from, target: 'Document-gone' as PageId, position: 'after' }))).toMatchObject({
      kind: 'invalid',
    });
    expect(query('Document').count()).toBe(1);
  });
});
