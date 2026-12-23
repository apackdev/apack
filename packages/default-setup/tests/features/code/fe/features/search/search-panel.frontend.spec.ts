// The search panel over its surface: what is in the box is what the results under it are of, whoever started the
// search, and the results say what was found where, and when there is more of it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { provide as providePackState } from '#generated/state-fe.ts';
import type { SearchResult } from '#features/code/be/types.ts';
import codeState, { setEditorSelectionGetter } from '#features/code/fe/state.ts';
import { button, input, mount, unmountAll } from '../../../../../_support/page.ts';
import { startMachine } from '../../_support/asks.ts';

vi.mock('#features/code/fe/features/CodePanelHeader.vue', () => ({ default: { render: () => null } }));
const { default: SearchPanel } = await import('#features/code/fe/features/search/SearchPanel.vue');

const started = () => startMachine(codeState, { id: 'default-setup/code' });
let h: ReturnType<typeof started>;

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
  h = started();
  h.send({ type: 'SURFACE_STARTED', ownsAppLayout: true });
  await h.latestAsk('GET_CODE_START').answer({ baseDirectory: '/work' });
});
afterEach(() => {
  unmountAll();
  h.stop();
  setEditorSelectionGetter(null);
  stopFeTestRuntime();
  vi.unstubAllGlobals();
});

const searches = () => h.asksOf('search.SEARCH_FILES').map((ask) => ask.event.query);
const box = () => input('Search in files');
const type = async (text: string) => {
  box().value = text;
  box().dispatchEvent(new Event('input', { bubbles: true }));
  await vi.waitFor(() => expect(searches().at(-1)).toBe(text));
};
const answer = async (result: SearchResult, complete = true) => {
  h.latestAsk('search.SEARCH_FILES').tell({ result });
  await h.latestAsk('search.SEARCH_FILES').answer({ complete });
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

  expect(h.read().data.pendingRevealLine).toMatchObject({ filePath: '/work/src/a.ts', line: 3, column: 5 });
});
