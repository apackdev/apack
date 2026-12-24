// The search panel over its surface: what is in the box is what the results under it are of, whoever started the
// search, and the results say what was found where, and when there is more of it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { provide as providePackState } from '#generated/fe.ts';
import type { SearchResult } from '#features/code/be/types.ts';
import { setEditorSelectionGetter } from '#features/code/fe/state.ts';
import { button, input, mount, unmountAll } from '../../../../../_support/page.ts';
import { startCode, type CodeSurface } from '../../_support/code-surface.ts';

vi.mock('#features/code/fe/features/CodePanelHeader.vue', () => ({ default: { render: () => null } }));
const { default: SearchPanel } = await import('#features/code/fe/features/search/SearchPanel.vue');

let h: CodeSurface;

const show = async () => {
  await mount(SearchPanel, {}, (app) => providePackState(app, h.sys));
  await nextTick();
};

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  startFeTestRuntime();
  h = await startCode({ baseDirectory: '/work' });
});
afterEach(() => {
  unmountAll();
  h.stop();
  setEditorSelectionGetter(null);
  stopFeTestRuntime();
  vi.unstubAllGlobals();
});

const searches = () => h.asksOf('searchFiles').map((ask) => ask.event.query);
const box = () => input('Search in files');
const type = async (text: string) => {
  box().value = text;
  box().dispatchEvent(new Event('input', { bubbles: true }));
  await vi.waitFor(() => expect(searches().at(-1)).toBe(text));
};
const answer = async (result: SearchResult, complete = true) => {
  h.latestAsk('searchFiles').tell(result);
  await h.latestAsk('searchFiles').answer({ complete });
  await nextTick();
};
const inFile: SearchResult = {
  path: '/work/src/a.ts',
  matches: [
    {
      line: 3,
      column: 5,
      lineText: 'the needle and the needle',
      ranges: [
        { start: 4, end: 10 },
        { start: 19, end: 25 },
      ],
    },
  ],
};
const marked = () => [...document.querySelectorAll('mark')].map((mark) => mark.textContent);

it('marks each place in a line, and counts them all', async () => {
  await show();
  await type('needle');
  await answer(inFile);

  expect(marked()).toEqual(['needle', 'needle']);
  expect(document.querySelector('mark')?.parentElement?.textContent).toBe('the needle and the needle');
  expect(document.body.textContent).toContain('2 results in 1 files');
});

it('says that it searches from the first letter on, and that nothing was found only once nothing was', async () => {
  const says = () => document.body.textContent;
  await show();
  box().value = 'needle';
  box().dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
  expect(searches(), 'what is typed next is waited for').toEqual([]);
  expect(says()).toContain('Searching...');
  expect(says()).not.toContain('No results found');

  await vi.waitFor(() => expect(searches()).toEqual(['needle']));
  await nextTick();
  expect(says()).toContain('Searching...');
  await h.latestAsk('searchFiles').answer({ complete: true });
  await nextTick();
  expect(says()).toContain('No results found');
  expect(says()).not.toContain('Searching...');

  // Asked for another way, the same words are searched for again
  button('Match Case').click();
  await vi.waitFor(() => expect(says()).toContain('Searching...'));
  expect(searches()).toEqual(['needle']);
  expect(says()).not.toContain('No results found');
});

it('leaves what was found where it is until the next search begins', async () => {
  await show();
  await type('needle');
  await answer(inFile);

  box().value = 'needles';
  box().dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
  expect(marked()).toEqual(['needle', 'needle']);

  await vi.waitFor(() => expect(searches().at(-1)).toBe('needles'));
  await nextTick();
  expect(marked()).toEqual([]);
  expect(document.body.textContent).toContain('Searching...');
});

it('is shown again with the text its results are of', async () => {
  await show();
  await type('needle');
  await answer(inFile);
  unmountAll();

  await show();

  expect(box().value).toBe('needle');
  expect(marked()).toEqual(['needle', 'needle']);
  expect(searches(), 'nothing is searched for again').toEqual(['needle']);
});

it('says so when there is more than one search finds', async () => {
  await show();
  await type('e');
  await answer(inFile, false);
  expect(document.querySelector('[role="status"]')?.textContent).toContain('Too many matches');

  await type('needle');
  await answer(inFile);
  expect(document.querySelector('[role="status"]')).toBeNull();
});

it('searches for the text selected in an editor, and once: shown again later, it has what was searched for since', async () => {
  setEditorSelectionGetter(() => 'selected');
  h.send({ type: 'FOCUS_SEARCH' });
  await show();
  expect([box().value, searches()]).toEqual(['selected', ['selected']]);

  await type('typed since');
  unmountAll();
  await show();
  expect([box().value, searches()]).toEqual(['typed since', ['selected', 'typed since']]);

  // With the panel already shown
  h.send({ type: 'FOCUS_SEARCH' });
  await vi.waitFor(() => expect(box().value).toBe('selected'));
  expect(searches()).toEqual(['selected', 'typed since', 'selected']);
  await vi.waitFor(() => expect(document.activeElement).toBe(box()));

  // Nothing selected leaves what is there
  setEditorSelectionGetter(() => '');
  h.send({ type: 'FOCUS_SEARCH' });
  await nextTick();
  expect(box().value).toBe('selected');
  expect(searches()).toHaveLength(3);
});

it('opens a file at the place its row shows', async () => {
  await show();
  await type('needle');
  await answer(inFile);

  button('3the needle and the needle').click();

  expect(h.held('/work/src/a.ts').goTo).toMatchObject({ line: 3, column: 5 });
});
