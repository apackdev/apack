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

/** Two flows, the first the root flow and with a node in it */
function addFlows(): { main: string; node: string } {
  const node = boundEars().create('Node', { label: 'Start', nodeType: 'listener' }).id();
  const main = boundEars().create('Flow', { label: 'Main', flowType: 'workflow' }).link('contains', node).grant('root_flow').id();
  boundEars().create('Flow', { label: 'Other', flowType: 'workflow' });
  return { main, node };
}

describe('the first text', () => {
  it('shows rows of the type there are most of', async () => {
    addFlows();
    boundEars().create('Document', { title: 'One' });
    for (const kind of ['query', 'transaction'] as const) expect(firstCode(kind, readCatalog())).toContain("query('Flow')");
    await expect(run('query', firstCode('query', readCatalog()))).resolves.toMatchObject([{ label: 'Other' }, { label: 'Main' }]);
    await expect(run('transaction', firstCode('transaction', readCatalog()))).resolves.toMatchObject({ label: 'Other' });
  });

  it('runs where there is nothing yet', async () => {
    await expect(run('query', firstCode('query', readCatalog()))).resolves.toEqual([]);
    await expect(run('transaction', firstCode('transaction', readCatalog()))).resolves.toBeUndefined();
  });
});

describe('something chosen from what is there', () => {
  it('is shown: rows of a type, rows with a field, and rows with a link', async () => {
    const { main, node } = addFlows();
    await expect(run('query', codeFor({ kind: 'type', name: 'Node' }))).resolves.toMatchObject([{ id: node, label: 'Start' }]);
    await expect(run('query', codeFor({ kind: 'field', name: 'nodeType' }))).resolves.toEqual([{ id: node, nodeType: 'listener' }]);
    await expect(run('query', codeFor({ kind: 'relation', name: 'contains' }))).resolves.toMatchObject([
      { id: main, label: 'Main', links: 1, first: [node] },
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
    for (const fill of [() => {}, addFlows]) {
      resetTestData();
      fill();
      for (const [title, code] of examples(kind)) {
        if (title !== 'Undo everything') await expect(run(kind, code), title).resolves.toBeDefined();
      }
    }
  });

  it('answers what it says', async () => {
    const { main, node } = addFlows();
    await expect(runExample('query', 'What a row leads to')).resolves.toEqual([{ id: node, label: 'Start', nodeType: 'listener' }]);
    await expect(runExample('query', 'What leads to a row')).resolves.toEqual([{ id: main, label: 'Main' }]);
    await expect(runExample('query', 'Rows with something counted')).resolves.toMatchObject([{ nodes: 1 }, { nodes: 0 }]);
    expect(((await runExample('query', 'Rows of each type')) as unknown[]).slice(0, 3)).toEqual([
      { name: 'Flow', count: 2 },
      { name: 'Node', count: 1 },
      { name: expect.any(String), count: 0 },
    ]);
    await expect(runExample('transaction', 'Give a role to one row alone')).resolves.toEqual({ before: [main], now: [main] });
  });

  it('that writes leaves only what the last one deletes', async () => {
    const { id: own } = boundEars().create('Document', { title: 'Example', content: 'My own' }).row();
    await expect(runExample('transaction', 'Add rows and link them')).resolves.toMatchObject({ links: [{ kind: 'has_page' }] });
    await expect(runExample('transaction', 'A link that may not be')).resolves.toMatch(/cycle|has_page/);
    expect(pages()).toBe(1 + 4);
    await expect(runExample('transaction', 'Change rows')).resolves.toMatchObject({ after: Array(4).fill({ content: 'Changed' }) });
    await expect(runExample('transaction', 'Undo everything')).rejects.toThrow('Within the transaction there were 5');
    expect(pages()).toBe(1 + 4);
    await expect(runExample('transaction', 'Delete rows')).resolves.toEqual({ deleted: 4 });
    expect(boundEars().query('Document').pick(['title', 'content'])).toEqual([{ id: own, title: 'Example', content: 'My own' }]);
  });

  it('is only of what a pack here has: none writes pages where there are none', () => {
    const { types, ...rest } = readCatalog();
    const without = { ...rest, types: types.filter(({ name }) => name !== 'Document') };
    const code = examplesOf('transaction', without).map((example) => example.code);
    expect(code).toHaveLength(1);
    expect(code.join()).not.toContain('Document');
  });
});
