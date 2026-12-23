// The files of a linked folder are the user's own, and what the library does to them has no undo: a name that is taken
// is refused and what has it stays as it is, a save without text leaves the text, and nothing the library stores is
// moved into a folder that shows only what is on disk.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { startApp } from '@apackdev/testing/harness';
import type { EARS } from '#generated/ears.ts';
import { repository } from '#generated/repository.ts';
import { libraryService } from '#features/library/be/services/library.ts';

const WINDOW = { client: 'c-main' };

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A library with one folder of it on disk, holding `files` (a name ending in `/` is a folder) */
async function linked(files: Record<string, string>) {
  const app = await startApp({ systems: ['library'] });
  await app.connect();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-disk-'));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    if (name.endsWith('/')) fs.mkdirSync(path.join(dir, name));
    else fs.writeFileSync(path.join(dir, name), text);
  }
  const folderId = repository.libraryCommands.createSymlinkCollection('On disk', dir).id as EARS.EntityId;
  return {
    app,
    folderId,
    /** The id of what is at `name` in the folder */
    at: (name: string) => `symlink:${folderId}/${name}` as EARS.EntityId,
    /** Every file under the folder, by its path in it */
    onDisk: () =>
      Object.fromEntries(
        (fs.readdirSync(dir, { recursive: true, withFileTypes: true }) as fs.Dirent[])
          .filter((each) => each.isFile())
          .map((each) => path.join(each.parentPath, each.name))
          .map((file) => [path.relative(dir, file), fs.readFileSync(file, 'utf8')]),
      ),
  };
}

const taken = (name: string) => ({ ok: false, failure: { kind: 'taken', message: expect.stringContaining(name) } });

it('makes a new file with its text, and none where the name is taken', async () => {
  const { app, folderId, onDisk } = await linked({ 'plan.md': 'mine' });
  const create = (name: string) =>
    app.ask(
      'library',
      { type: 'CREATE_DOCUMENT', name, content: [{ type: 'markdown', text: 'new' }], tags: [], collectionId: folderId },
      WINDOW,
    );

  expect(await create('plan.md')).toMatchObject(taken('plan.md'));
  expect(await create('other.md')).toMatchObject({ ok: true });
  expect(onDisk()).toEqual({ 'plan.md': 'mine', 'other.md': 'new' });
});

it('renames a file, and leaves both where the name is taken', async () => {
  const { app, at, onDisk } = await linked({ 'a.md': 'a', 'b.md': 'b' });
  const rename = (from: string, name: string) =>
    app.ask('library', { type: 'RENAME_ITEM', id: at(from), name, itemType: 'document' }, WINDOW);

  expect(await rename('a.md', 'b.md')).toMatchObject(taken('b.md'));
  expect(onDisk()).toEqual({ 'a.md': 'a', 'b.md': 'b' });

  expect(await rename('a.md', 'A.md')).toMatchObject({ ok: true });
  expect(await rename('b.md', 'c.md')).toMatchObject({ ok: true });
  expect(onDisk()).toEqual({ 'A.md': 'a', 'c.md': 'b' });
});

it('moves files into another folder, or none of them where one of their names is taken there', async () => {
  const files = { 'a.md': 'a', 'b.md': 'b', 'into/': '', 'into/b.md': 'kept' };
  const { app, at, onDisk } = await linked(files);
  const move = (...names: string[]) => app.ask('library', { type: 'MOVE_ITEMS', ids: names.map(at), targetFolderId: at('into') }, WINDOW);

  expect(await move('a.md', 'b.md')).toMatchObject(taken('b.md'));
  expect(onDisk()).toEqual({ 'a.md': 'a', 'b.md': 'b', [path.join('into', 'b.md')]: 'kept' });

  expect(await move('a.md')).toMatchObject({ ok: true });
  expect(onDisk()).toEqual({ 'b.md': 'b', [path.join('into', 'a.md')]: 'a', [path.join('into', 'b.md')]: 'kept' });
});

it('keeps two files of one name from different folders apart when both are moved', async () => {
  const { app, at, onDisk } = await linked({ 'one/': '', 'one/a.md': '1', 'two/': '', 'two/a.md': '2', 'into/': '' });
  const ids = [at('one/a.md'), at('two/a.md')];

  expect(await app.ask('library', { type: 'MOVE_ITEMS', ids, targetFolderId: at('into') }, WINDOW)).toMatchObject(taken('a.md'));
  expect(onDisk()).toEqual({ [path.join('one', 'a.md')]: '1', [path.join('two', 'a.md')]: '2' });
});

it('leaves the text of a file an update brings none for', async () => {
  const { at, onDisk } = await linked({ 'plan.md': 'mine' });

  expect(await libraryService.update({ id: at('plan.md'), tags: ['read'] })).toMatchObject({
    name: 'plan.md',
    content: [expect.objectContaining({ text: 'mine' })],
  });
  expect(onDisk()).toEqual({ 'plan.md': 'mine' });

  await libraryService.update({ id: at('plan.md'), content: '' });
  expect(onDisk(), 'empty text is text').toEqual({ 'plan.md': '' });
});

it('refuses to save a file whose linked folder is gone from the library, instead of answering that it is saved', async () => {
  const { app, at, folderId, onDisk } = await linked({ 'plan.md': 'mine' });
  repository.libraryCommands.deleteItems([folderId]);

  const save = {
    type: 'UPDATE_DOCUMENT',
    id: at('plan.md'),
    name: 'plan.md',
    content: [{ type: 'markdown', text: 'typed' }],
    tags: [],
  } as const;
  expect(await app.ask('library', save, WINDOW)).toMatchObject({ ok: false, failure: { kind: 'not-found' } });
  expect(onDisk()).toEqual({ 'plan.md': 'mine' });
});

it('keeps what the library stores out of a folder on disk, which would show it nowhere', async () => {
  const { app, at, folderId, onDisk } = await linked({ 'plan.md': 'mine', 'into/': '' });
  const stored = repository.libraryCommands.createDocument('Stored', [{ type: 'markdown', text: 'kept' }], []).id as EARS.EntityId;
  const refused = { ok: false, failure: { kind: 'invalid', message: expect.stringContaining('on disk') } };

  for (const targetFolderId of [folderId, at('into')]) {
    expect(await app.ask('library', { type: 'MOVE_ITEMS', ids: [stored], targetFolderId }, WINDOW)).toMatchObject(refused);
    await expect(libraryService.move([stored], targetFolderId)).rejects.toThrow('on disk');
  }
  // Nothing of a selection moves where part of it cannot
  expect(await app.ask('library', { type: 'MOVE_ITEMS', ids: [at('plan.md'), stored], targetFolderId: at('into') }, WINDOW)).toMatchObject(
    refused,
  );
  expect(onDisk()).toEqual({ 'plan.md': 'mine' });
  expect((await libraryService.list()).map((item) => item.id)).toContain(stored);
});
