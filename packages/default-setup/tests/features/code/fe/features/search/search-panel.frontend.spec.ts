// The search panel over its surface: what is in the box is what the results under it are of, whoever started the
// search, and the results say what was found where, and when there is more of it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startFeTestRuntime, fakeSettings, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { byRole, press, settle } from '@apackdev/sdk/testing/fe';
import { provide } from '#generated/fe.ts';
import type { SearchMatch, SearchResult } from '#features/code/be/types.ts';
import SearchPanel from '#features/code/fe/features/search/SearchPanel.vue';
import { setEditorSelectionGetter } from '#features/code/fe/state.ts';
import { mount, unmountAll } from '../../../../../_support/page.ts';
import { click } from '../../../../../_support/pointer.ts';
import { startCode, type CodeSurface } from '../../_support/code-surface.ts';
import { quietShell } from '../../_support/shell.ts';

let h: CodeSurface;
const toShell: string[] = [];

const show = () => mount(SearchPanel, {}, (app) => provide(app, h.sys));

beforeEach(async () => {
  localStorage.clear();
  toShell.length = 0;
  const shell = { ...(quietShell() as object), send: (_: unknown, { type }: { type: string }) => toShell.push(type) };
  startFeTestRuntime({ settings: fakeSettings(), stateSystem: shell as never });
  h = await startCode({ baseDirectory: '/work' });
});
afterEach(() => {
  unmountAll();
  h.stop();
  setEditorSelectionGetter(null);
  stopFeTestRuntime();
});

const searches = () => h.asksOf('searchFiles').map((ask) => ask.event.query);
const field = (name: string) => byRole(name === 'Search in files' ? 'searchbox' : 'textbox', name) as HTMLInputElement;
const box = () => field('Search in files');
const says = () => document.body.textContent!.replace(/\s+/g, ' ');
const status = () => document.querySelector('[role="status"]')?.textContent;

async function write(name: string, text: string): Promise<void> {
  field(name).value = text;
  field(name).dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}
/** Searches for a text at once, as Enter does */
async function search(text: string): Promise<void> {
  await write('Search in files', text);
  box().focus();
  await press('Enter');
}
async function find(results: SearchResult[], complete = true): Promise<void> {
  for (const result of results) h.latestAsk('searchFiles').tell(result);
  await h.latestAsk('searchFiles').answer({ complete });
  await settle();
}
const match = (line: number, lineText: string, ...starts: number[]): SearchMatch => ({
  line,
  column: starts[0]! + 1,
  lineText,
  ranges: starts.map((start) => ({ start, end: start + 'needle'.length })),
});
const inFile: SearchResult = { path: '/work/src/a.ts', matches: [match(3, 'the needle and the needle', 4, 19)] };

const marked = () => [...document.querySelectorAll('mark')].map((mark) => mark.textContent);
const rows = () => [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')];
const texts = () => rows().map((row) => row.textContent!.replace(/\s+/g, ' ').trim());

it('marks each place in a line, and counts them all', async () => {
  await show();
  await search('needle');
  await find([inFile, { path: '/work/b.ts', matches: [match(1, 'needle', 0)] }]);

  expect(marked()).toEqual(['needle', 'needle', 'needle']);
  expect(texts()).toEqual(['a.tssrc2', '3the needle and the needle', 'b.ts1', '1needle']);
  expect(status()).toBe('3 results in 2 files');
});

it('says that it searches from the first letter on, and that nothing matches only once nothing does', async () => {
  await show();
  expect(says()).toContain('Find text in the files of this folder');
  await write('Search in files', 'needle');
  expect(searches(), 'what is typed next is waited for').toEqual([]);
  expect(status()).toBe('Searching…');
  expect(says()).not.toContain('Nothing matches');

  await vi.waitFor(() => expect(searches()).toEqual(['needle']));
  await settle();
  expect(status()).toBe('Searching…');
  await find([]);
  expect(says()).toContain('Nothing matches “needle”');
  expect(status()).toBeUndefined();

  // Asked for another way, the same words are searched for again
  click(byRole('button', 'Match case'));
  await settle();
  expect(byRole('button', 'Match case').getAttribute('aria-pressed')).toBe('true');
  expect(status()).toBe('Searching…');
  expect(says()).not.toContain('Nothing matches');
});

it('searches by the switches, in the files that are included, and in none that are left out', async () => {
  await show();
  for (const name of ['Match whole word', 'Use regular expression']) click(byRole('button', name));
  await write('Include', '*.ts, src');
  await write('Exclude', 'dist');
  await search('needle');
  expect(h.latestAsk('searchFiles').event).toMatchObject({ query: 'needle', includePattern: '*.ts, src', excludePattern: 'dist' });
  expect(h.latestAsk('searchFiles').event).toMatchObject({ caseSensitive: false, wholeWord: true, useRegex: true });
});

it('counts the files as they are found', async () => {
  await show();
  await search('needle');
  h.latestAsk('searchFiles').tell(inFile);
  await vi.waitFor(() => expect(status()).toBe('Searching… 1 file'));
  await find([]);
  expect(status()).toBe('2 results in 1 file');
});

it('is shown again with the text its results are of, which takes the keys', async () => {
  await show();
  await search('needle');
  await find([inFile]);
  unmountAll();

  await show();

  expect([box().value, marked()]).toEqual(['needle', ['needle', 'needle']]);
  expect(searches(), 'nothing is searched for again').toEqual(['needle']);
  await settle();
  expect(document.activeElement).toBe(box());
  expect([box().selectionStart, box().selectionEnd], 'another is typed over it').toEqual([0, 6]);
});

it('says so when there is more than one search finds', async () => {
  await show();
  await search('e');
  await find([inFile], false);
  expect(says()).toContain('Too many results to show them all');

  await search('needle');
  await find([inFile]);
  expect(says()).not.toContain('Too many results');
});

it('says why it could not search, and tries again where that can help', async () => {
  await show();
  const alert = () => document.querySelector('[role="alert"]')?.textContent?.replace(/\s+/g, ' ').trim();
  await search('(');
  await h.latestAsk('searchFiles').refuse('"(" isn\'t a valid regular expression: unclosed group', { kind: 'search' });
  await settle();
  expect(alert()).toBe('"(" isn\'t a valid regular expression: unclosed group');
  expect(says(), 'which is another thing than that there is none').not.toContain('Nothing matches');

  await search('needle');
  await h.latestAsk('searchFiles').refuse('The code system is not running', { kind: 'unavailable' });
  await settle();
  expect(alert()).toContain("Couldn't search: The code system is not running");
  click(byRole('button', 'Try again'));
  expect(searches()).toEqual(['(', 'needle', 'needle']);
  await find([inFile]);
  expect(alert()).toBeUndefined();
});

it('searches for the text selected in an editor, and once: shown again later, it has what was searched for since', async () => {
  setEditorSelectionGetter(() => 'selected');
  h.send({ type: 'FOCUS_SEARCH' });
  await show();
  expect([box().value, searches()]).toEqual(['selected', ['selected']]);

  await search('typed since');
  unmountAll();
  await show();
  expect([box().value, searches()]).toEqual(['typed since', ['selected', 'typed since']]);

  // With the panel already shown, and the keys somewhere else
  field('Include').focus();
  h.send({ type: 'FOCUS_SEARCH' });
  await vi.waitFor(() => expect(box().value).toBe('selected'));
  expect(searches()).toEqual(['selected', 'typed since', 'selected']);
  await vi.waitFor(() => expect(document.activeElement).toBe(box()));

  // Nothing selected leaves what is there
  setEditorSelectionGetter(() => '');
  h.send({ type: 'FOCUS_SEARCH' });
  await settle();
  expect(box().value).toBe('selected');
  expect(searches()).toHaveLength(3);
});

describe('the results', () => {
  it('open a file at the place a row shows, where it can be seen, and keep its tab after a second press', async () => {
    await show();
    await search('needle');
    await find([inFile]);

    click(rows()[1]!);
    expect(h.held('/work/src/a.ts').goTo).toMatchObject({ line: 3, column: 5 });
    expect(toShell).toContain('RESTORE_CHAT');
    expect(h.tab('/work/src/a.ts')).toMatchObject({ isPreview: true });
    rows()[1]!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(h.tab('/work/src/a.ts')).not.toMatchObject({ isPreview: true });
  });

  it('are folded one file at a time or all at once, which opens nothing', async () => {
    await show();
    await search('needle');
    const other = { path: '/work/b.ts', matches: [match(1, 'needle', 0)] };
    await find([inFile, other]);

    click(rows()[0]!);
    await settle();
    expect(texts()).toEqual(['a.tssrc2', 'b.ts1', '1needle']);
    click(byRole('button', 'Collapse all'));
    await settle();
    expect(texts()).toEqual(['a.tssrc2', 'b.ts1']);
    click(rows()[1]!);
    await settle();
    expect(texts()).toEqual(['a.tssrc2', 'b.ts1', '1needle']);
    expect(h.names()).toEqual([]);
  });

  it('stay as they are where they are not drawn yet, as one that is drawn is folded or opened', async () => {
    await show();
    await search('needle');
    const paths = Array.from({ length: 900 }, (_, index) => `/work/${index}.ts`);
    await find(paths.map((path) => ({ path, matches: [match(1, 'needle', 0)] })));
    const folded = () => (h.child('search') as { data: { foldedPaths: string[] } }).data.foldedPaths;
    const pressFirst = () => (click(rows()[0]!), settle());
    expect(rows().length).toBeLessThan(paths.length);

    await pressFirst();
    expect(folded()).toEqual(['/work/0.ts']);
    click(byRole('button', 'Collapse all'));
    await settle();
    await pressFirst();
    expect(folded()).toEqual(paths.slice(1));
  });

  it('are drawn as far as they are looked at, and from their start for another search', async () => {
    await show();
    await search('needle');
    const long = (path: string) => ({ path, matches: Array.from({ length: 700 }, (_, index) => match(index + 1, 'needle', 0)) });
    await find([long('/work/a.ts')]);
    const drawn = rows().length;
    expect(drawn).toBeLessThan(400);
    expect(status()).toBe('700 results in 1 file');

    const list = document.querySelector('[role="tree"]')!.closest('.overflow-y-auto')!;
    list.dispatchEvent(new Event('scroll'));
    await settle();
    expect(rows().length).toBeGreaterThan(drawn);

    list.scrollTop = 500;
    await search('needles');
    await find([long('/work/b.ts')]);
    expect([rows().length, list.scrollTop]).toEqual([drawn, 0]);
  });
});
