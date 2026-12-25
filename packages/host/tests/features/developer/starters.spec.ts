// What the console's editor starts from: every text runs as it is, on data and on none.
import { beforeEach, describe, expect, it } from 'vitest';
import { boundEars } from '@apackdev/sdk/ears';
import { resetTestData, startTestRuntime } from '@apackdev/sdk/testing';
import { readCatalog } from '../../../src/features/developer/be/data.ts';
import { runCode } from '../../../src/features/developer/be/console.ts';
import type { CodeRequest } from '../../../src/features/developer/data.ts';
import { codeFor, examplesOf, firstCode } from '../../../src/features/developer/starters.ts';
import { PAGES } from './pages.ts';

startTestRuntime(PAGES);
beforeEach(() => resetTestData());

const run = async (kind: CodeRequest['kind'], code: string) => (await runCode({ kind, code })).result;
const examples = (kind: CodeRequest['kind']) => new Map(examplesOf(kind, readCatalog()).map(({ title, code }) => [title, code]));
const runExample = (kind: CodeRequest['kind'], title: string) => run(kind, examples(kind).get(title)!);
const pages = () => boundEars().query('Document').count();

/** Three pages, the last but one with another under it */
function addPages(): { main: string; start: string } {
  const start = boundEars().create('Document', { title: 'Start', icon: '🚀' }).id();
  const main = boundEars().create('Document', { title: 'Main' }).link('has_page', start).id();
  boundEars().create('Document', { title: 'Other' });
  return { main, start };
}

describe('the first text', () => {
  it('shows rows of the type there are most of', async () => {
    addPages();
    for (const kind of ['query', 'transaction'] as const) expect(firstCode(kind, readCatalog())).toContain("query('Document')");
    await expect(run('query', firstCode('query', readCatalog()))).resolves.toMatchObject([
      { title: 'Other' },
      { title: 'Main' },
      { title: 'Start' },
    ]);
    await expect(run('transaction', firstCode('transaction', readCatalog()))).resolves.toMatchObject({ title: 'Other' });
  });

  it('runs where there is nothing yet', async () => {
    await expect(run('query', firstCode('query', readCatalog()))).resolves.toEqual([]);
    await expect(run('transaction', firstCode('transaction', readCatalog()))).resolves.toBeUndefined();
  });
});

describe('something chosen from what is there', () => {
  it('is shown: rows of a type, rows with a field, and rows with a link', async () => {
    const { main, start } = addPages();
    await expect(run('query', codeFor({ kind: 'type', name: 'Document' }))).resolves.toMatchObject([
      { title: 'Other' },
      { id: main, title: 'Main' },
      { id: start, title: 'Start' },
    ]);
    await expect(run('query', codeFor({ kind: 'field', name: 'icon' }))).resolves.toEqual([{ id: start, icon: '🚀' }]);
    await expect(run('query', codeFor({ kind: 'relation', name: 'has_page' }))).resolves.toMatchObject([
      { id: main, title: 'Main', links: 1, first: [start] },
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
    for (const fill of [() => {}, addPages]) {
      resetTestData();
      fill();
      for (const [title, code] of examples(kind)) {
        if (title !== 'Roll back a transaction') await expect(run(kind, code), title).resolves.toBeDefined();
      }
    }
  });

  it('answers what it says', async () => {
    const { main, start } = addPages();
    await expect(runExample('query', 'Follow links from a row')).resolves.toMatchObject([{ id: start, title: 'Start' }]);
    await expect(runExample('query', 'Follow links to a row')).resolves.toMatchObject([{ id: main, title: 'Main' }]);
    await expect(runExample('query', 'Count the links of rows')).resolves.toMatchObject([{ id: main, links: 1 }]);
    expect(((await runExample('query', 'Row count by type')) as unknown[]).slice(0, 2)).toEqual([
      { name: 'Document', count: 3 },
      { name: expect.any(String), count: 0 },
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
    const { id: own } = boundEars().create('Document', { title: 'Example', content: 'My own' }).row();
    await expect(runExample('transaction', 'Create and link rows')).resolves.toMatchObject({ links: [{ kind: 'has_page' }] });
    await expect(runExample('transaction', "A link that isn't allowed")).resolves.toMatch(/cycle|has_page/);
    expect(pages()).toBe(1 + 4);
    await expect(runExample('transaction', 'Update rows')).resolves.toMatchObject({ after: Array(4).fill({ content: 'Changed' }) });
    await expect(runExample('transaction', 'Roll back a transaction')).rejects.toThrow('Pages before the rollback: 5');
    expect(pages()).toBe(1 + 4);
    await expect(runExample('transaction', 'Delete rows')).resolves.toEqual({ deleted: 4 });
    expect(boundEars().query('Document').pick(['title', 'content'])).toEqual([{ id: own, title: 'Example', content: 'My own' }]);
  });

  it('is only of what a pack here has: none writes pages where there are none', () => {
    const { types, ...rest } = readCatalog();
    const without = { ...rest, types: types.filter(({ name }) => name !== 'Document') };
    const written = examplesOf('transaction', { ...without, roles: ['pinned'] });
    expect(written.map(({ title }) => title)).toEqual(['Give a role to a single row']);
  });
});
