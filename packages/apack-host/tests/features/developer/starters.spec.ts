// What the console's editor starts from: every text runs as it is, on data and on none.
import { beforeEach, describe, expect, it } from 'vitest';
import { boundEars } from '@apackdev/sdk/ears';
import { resetTestData, startTestRuntime } from '@apackdev/sdk/testing';
import { readCatalog } from '../../../src/features/developer/be/data.ts';
import { runCode } from '../../../src/features/developer/be/console.ts';
import type { CodeRequest } from '../../../src/features/developer/data.ts';
import { codeFor, examplesOf, firstCode } from '../../../src/features/developer/starters.ts';

startTestRuntime();
beforeEach(() => resetTestData());

const run = async (kind: CodeRequest['kind'], code: string) => (await runCode({ kind, code })).result;
const examples = (kind: CodeRequest['kind']) => new Map(examplesOf(kind, readCatalog()).map(({ title, code }) => [title, code]));
const runExample = (kind: CodeRequest['kind'], title: string) => run(kind, examples(kind).get(title)!);
const folders = () => boundEars().query('Collection').where('name', 'Example').count();

/** Two folders, the first with a document in it */
function addFolders(): { main: string; page: string } {
  const page = boundEars().create('Document', { name: 'Start', content: {} }).id();
  const main = boundEars().create('Collection', { name: 'Main' }).link('contains', page).id();
  boundEars().create('Collection', { name: 'Other' });
  return { main, page };
}

describe('the first text', () => {
  it('shows rows of the type there are most of', async () => {
    addFolders();
    for (const kind of ['query', 'transaction'] as const) expect(firstCode(kind, readCatalog())).toContain("query('Collection')");
    await expect(run('query', firstCode('query', readCatalog()))).resolves.toMatchObject([{ name: 'Other' }, { name: 'Main' }]);
    await expect(run('transaction', firstCode('transaction', readCatalog()))).resolves.toMatchObject({ name: 'Other' });
  });

  it('runs where there is nothing yet', async () => {
    await expect(run('query', firstCode('query', readCatalog()))).resolves.toEqual([]);
    await expect(run('transaction', firstCode('transaction', readCatalog()))).resolves.toBeUndefined();
  });
});

describe('something chosen from what is there', () => {
  it('is shown: rows of a type, rows with a field, and rows with a link', async () => {
    const { main, page } = addFolders();
    await expect(run('query', codeFor({ kind: 'type', name: 'Document' }))).resolves.toMatchObject([{ id: page, name: 'Start' }]);
    await expect(run('query', codeFor({ kind: 'field', name: 'content' }))).resolves.toEqual([{ id: page, content: {} }]);
    await expect(run('query', codeFor({ kind: 'relation', name: 'contains' }))).resolves.toMatchObject([
      { id: main, name: 'Main', links: 1, first: [page] },
    ]);
  });

  it('is asked for by its own name, whatever is in that', async () => {
    const name = String.raw`it's\here`;
    await expect(run('query', codeFor({ kind: 'field', name }))).resolves.toEqual([]);
    expect(codeFor({ kind: 'field', name })).toContain(String.raw`has('it\'s\\here')`);
  });
});

describe('an example', () => {
  it.each(['query', 'transaction'] as const)('of a %s runs on data and on none', async (kind) => {
    for (const fill of [() => {}, addFolders]) {
      resetTestData();
      fill();
      for (const [title, code] of examples(kind)) {
        if (title !== 'Undo everything') await expect(run(kind, code), title).resolves.toBeDefined();
      }
    }
  });

  it('answers what it says', async () => {
    const { main, page } = addFolders();
    await expect(runExample('query', 'What a row leads to')).resolves.toMatchObject([{ id: page, name: 'Start' }]);
    await expect(runExample('query', 'What leads to a row')).resolves.toMatchObject([{ id: main, name: 'Main' }]);
    await expect(runExample('query', 'Rows with something counted')).resolves.toMatchObject([{ id: main, links: 1 }]);
    expect(((await runExample('query', 'Rows of each type')) as unknown[]).slice(0, 2)).toEqual([
      { name: 'Collection', count: 2 },
      { name: 'Document', count: 1 },
    ]);
  });

  it('of a role is there where the database has one, and names it', () => {
    const [example] = examplesOf('transaction', { ...readCatalog(), roles: ['pinned'] }).filter(({ title }) =>
      title.startsWith('Give a role'),
    );
    expect(example!.code).toContain("grantExclusive('pinned'");
    expect(examples('transaction').has(example!.title)).toBe(false);
  });

  it('that writes leaves only what the last one deletes', async () => {
    await expect(runExample('transaction', 'Add rows and link them')).resolves.toMatchObject({ links: [{ kind: 'parent_of' }] });
    await expect(runExample('transaction', 'A link that may not be')).resolves.toMatch(/cycle|parent_of/);
    expect(folders()).toBe(4);
    await expect(runExample('transaction', 'Change rows')).resolves.toMatchObject({ after: [{}, {}, {}, { description: 'Changed' }] });
    await expect(runExample('transaction', 'Undo everything')).rejects.toThrow('Within the transaction there were 5');
    expect(folders()).toBe(4);
    await expect(runExample('transaction', 'Delete rows')).resolves.toEqual({ deleted: 4 });
    expect(folders()).toBe(0);
  });
});
