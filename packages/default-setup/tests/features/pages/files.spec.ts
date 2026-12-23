// A folder on disk among the pages, as the windows work with it: what is asked of it, and which window hears of it.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { query } from '#features/pages/doors.ts';
import type { PageId } from '#features/pages/entities.ts';
import { filesIn, folderOf } from '../../_support/folders.ts';
import { answerOf, drawn, refusalOf, startPages } from '../../_support/pages.ts';

/** The app with a folder on disk among its pages */
async function linked(files: Record<string, string>) {
  const pages = await startPages();
  const folder = folderOf(files);
  const id = await answerOf(pages.run.linkFolder({ directory: folder }));
  return { ...pages, folder, id };
}

const page = (id: PageId) => query.withTrashed.ids(id).pickOne();

describe('a folder on disk', () => {
  it('stands among the pages under its own name, where it is put', async () => {
    const { run } = await startPages();
    const home = await answerOf(run.add({ page: { title: 'Home' } }));
    const folder = folderOf({ 'Recipes/cake.md': '' });
    const directory = path.join(folder, 'Recipes');
    const id = await answerOf(run.linkFolder({ directory: `  ${directory}/`, target: home, position: 'inside' }));
    expect(drawn()).toBe('Home(Recipes)');
    expect(page(id)).toMatchObject({ title: 'Recipes', path: directory });
  });

  it('is refused where there is none, and where only files go', async () => {
    const { run, folder, id } = await linked({ 'a.md': '' });
    expect(await refusalOf(run.linkFolder({ directory: path.join(folder, 'none') }))).toMatchObject({ kind: 'not-found' });
    expect(await refusalOf(run.linkFolder({ directory: path.join(folder, 'a.md') }))).toMatchObject({
      kind: 'invalid',
      message: '“a.md” is not a folder',
    });
    expect((await refusalOf(run.linkFolder({ directory: folder, target: id, position: 'inside' }))).kind).toBe('invalid');
    expect(query('Document').count()).toBe(1);
  });

  it('says that it is gone, and is found again where it went', async () => {
    const { run, folder, id } = await linked({ 'old/a.md': 'one\n' });
    await answerOf(run.relinkFolder({ id, directory: path.join(folder, 'old') }));
    expect(page(id)?.title, 'which has the name of the folder').toBe('old');
    fs.renameSync(path.join(folder, 'old'), path.join(folder, 'new'));
    expect(await refusalOf(run.listFiles({ id, file: '' }))).toMatchObject({ kind: 'not-found', message: '“old” is no longer there' });

    await answerOf(run.relinkFolder({ id, directory: path.join(folder, 'new') }));
    expect(page(id)).toMatchObject({ title: 'new', path: path.join(folder, 'new') });
    expect((await answerOf(run.listFiles({ id, file: '' }))).map(({ file }) => file)).toEqual(['a.md']);

    await answerOf(run.save({ id, field: 'title', text: 'Mine', base: 'new' }));
    await answerOf(run.relinkFolder({ id, directory: folder }));
    expect(page(id)?.title, 'unless the user gave it another').toBe('Mine');
  });

  it('is left on the disk when its page is deleted', async () => {
    const { run, folder, id } = await linked({ 'a.md': 'one\n' });
    await answerOf(run.trash({ ids: [id] }));
    await answerOf(run.emptyTrash());
    expect(filesIn(folder)).toEqual({ 'a.md': 'one\n' });
    expect(await refusalOf(run.readFile({ id, file: 'a.md' }))).toMatchObject({
      kind: 'not-found',
      message: 'This folder is not among the pages any more',
    });
  });
});

describe('a file in it', () => {
  it('is read, and saved as it is typed, unless something else changed it', async () => {
    const { run, folder, id } = await linked({ 'in/a.md': '---\na: 1\n---\none\n' });
    const file = { id, file: 'in/a.md' };
    expect(await answerOf(run.readFile(file))).toEqual({ head: '---\na: 1\n---\n', text: 'one' });
    expect(await answerOf(run.saveFile({ ...file, part: 'text', text: 'one two', base: 'one' }))).toEqual({ text: 'one two' });
    expect(filesIn(folder)).toEqual({ 'in/a.md': '---\na: 1\n---\none two\n' });

    fs.writeFileSync(path.join(folder, 'in/a.md'), 'theirs\n');
    expect(await refusalOf(run.saveFile({ ...file, part: 'text', text: 'one two three', base: 'one two' }))).toMatchObject({
      kind: 'changed',
      text: 'theirs',
    });
    expect(filesIn(folder)).toEqual({ 'in/a.md': 'theirs\n' });
  });

  it('is saved though its folder went to the trash meanwhile', async () => {
    const { run, folder, id } = await linked({ 'a.md': 'one\n' });
    await answerOf(run.trash({ ids: [id] }));
    await answerOf(run.saveFile({ id, file: 'a.md', part: 'text', text: 'one two', base: 'one' }));
    expect(filesIn(folder)).toEqual({ 'a.md': 'one two\n' });
  });

  it('is made under a name that is free, renamed, and never put over another', async () => {
    const { run, folder, id } = await linked({ 'in/': '', 'Untitled.md': 'mine' });
    expect(await answerOf(run.addFile({ id, file: '', name: 'Untitled.md' }))).toBe('Untitled 2.md');
    expect(await answerOf(run.addFile({ id, file: 'in', name: 'a.txt', text: 'one' }))).toBe('in/a.txt');
    expect(await answerOf(run.addFolder({ id, file: 'in', name: 'Folder' }))).toBe('in/Folder');
    expect(await answerOf(run.renameFile({ id, file: 'Untitled 2.md', name: 'b.md' }))).toBe('b.md');
    expect(await refusalOf(run.renameFile({ id, file: 'b.md', name: 'Untitled.md' }))).toMatchObject({
      kind: 'taken',
      message: '“Untitled.md” already exists there',
    });
    expect(filesIn(folder)).toEqual({ 'Untitled.md': 'mine', 'b.md': '', 'in/a.txt': 'one' });
  });

  it('moves within the folder and to another one', async () => {
    const { run, folder, id } = await linked({ 'in/': '', 'a.md': 'A', 'b.md': 'B' });
    const other = folderOf({ 'b.md': 'mine' });
    const otherId = await answerOf(run.linkFolder({ directory: other }));
    const move = (files: string[], into: { id: PageId; file: string }) =>
      run.moveFiles({ files: files.map((file) => ({ id, file })), into });
    expect((await refusalOf(move(['a.md', 'b.md'], { id: otherId, file: '' }))).kind).toBe('taken');
    expect([filesIn(folder), filesIn(other)], 'all of them or none').toEqual([{ 'a.md': 'A', 'b.md': 'B' }, { 'b.md': 'mine' }]);
    await answerOf(move(['b.md'], { id, file: 'in' }));
    await answerOf(move(['a.md'], { id: otherId, file: '' }));
    expect([filesIn(folder), filesIn(other)]).toEqual([{ 'in/b.md': 'B' }, { 'a.md': 'A', 'b.md': 'mine' }]);
  });

  it('is never outside the folder', async () => {
    const { run, id } = await linked({ 'a.md': 'A' });
    for (const asked of [
      run.readFile({ id, file: '../secret.md' }),
      run.listFiles({ id, file: '..' }),
      run.saveFile({ id, file: '/etc/hosts', part: 'text', text: '', base: '' }),
      run.moveFiles({ files: [{ id, file: '../secret.md' }], into: { id, file: '' } }),
    ]) {
      expect((await refusalOf(asked)).kind).toBe('invalid');
    }
  });

  it('is read out of a folder, and of no other page', async () => {
    const { run } = await startPages();
    const id = await answerOf(run.add({ page: { title: 'Home' } }));
    expect((await refusalOf(run.listFiles({ id, file: '' }))).kind).toBe('not-found');
  });
});

describe('the other windows', () => {
  it('read a file again when it was saved, and list the files again when one was made, renamed, moved or deleted', async () => {
    const { run, watch, folder, id } = await linked({ 'a.md': 'one\n' });
    const [tree, saves] = [watch('tree'), watch('fileSaves', { id })];
    const next = async <T>(watched: { next(): Promise<{ ok: boolean; value?: T }> }) => (await watched.next()).value;
    expect([(await next(tree))?.[0].fileChanges, await next(saves)]).toEqual([undefined, 0]);
    await answerOf(run.saveFile({ id, file: 'a.md', part: 'text', text: 'two', base: 'one' }));
    expect(await next(saves)).toBe(1);

    // The first the tree hears of is the file that was made, so typing in one is not drawn there
    const listed = async (asked: Promise<unknown>) => {
      await asked;
      return (await next(tree))?.[0].fileChanges;
    };
    expect(await listed(answerOf(run.addFile({ id, file: '', name: 'b.md' })))).toBe(1);
    expect(await listed(answerOf(run.addFolder({ id, file: '', name: 'in' })))).toBe(2);
    expect(await listed(answerOf(run.renameFile({ id, file: 'b.md', name: 'c.md' })))).toBe(3);
    expect(await listed(answerOf(run.moveFiles({ files: [{ id, file: 'c.md' }], into: { id, file: 'in' } })))).toBe(4);
    fs.rmSync(path.join(folder, 'in/c.md'));
    expect(await listed(answerOf(run.filesDeleted({ id, files: ['in/c.md'] })))).toBe(5);
    expect(saves.updates).toHaveLength(2);
    expect(page(id)?.updatedAt, 'none of it is an edit of the page').toBe(page(id)?.createdAt);
  });
});
