// The rows of a type: which of them are asked for, what is said when there are none, and a row beside them that can be
// looked at, copied and deleted
import type { DataRow, DataRows, DeveloperFeature, RowsRequest } from '@apackdev/host/fe';
import type { FeatureAsks, ViewsOf } from '@apackdev/sdk/define';
import { byRole, fakePrompts, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import RowsView from '@/views/developer/data/RowsView.vue';
import type { RowsPlace } from '@/views/developer/places';
import { fakeFeature } from '../../../_support/feature.ts';

/** How many rows there are, each with its number for a name */
let total: number;
let problem: string | undefined;
/** How many rows were looked through for the words, when it wasn't all of them */
let searched: number | undefined;
/** What else a row has */
let besides: Partial<DataRow>;
let feature: ReturnType<typeof start>;
let prompts: ReturnType<typeof fakePrompts>;
let copied: string[];
let stop: () => void;

const cell = (text: string) => ({ kind: 'text' as const, text });
const rowsOf = ({ type, from, count }: RowsRequest): DataRows | null => {
  if (problem) throw new Error(problem);
  if (type === 'Gone') return null;
  const shown = Array.from({ length: Math.max(Math.min(count, total - from), 0) }, (_, at) => from + at);
  const rows = shown.map((at) => ({ id: `Thread-${at}`, cells: [cell(`Thread-${at}`)] }));
  return { fields: ['id'], rows, total, ...(searched && { searched }) };
};
const rowOf = ({ id }: { id: string }): DataRow | null =>
  Number(id.split('-')[1]) < total
    ? {
        id,
        type: 'Thread',
        isInTrash: false,
        fields: [{ name: 'label', value: `Name of ${id}` }],
        roles: [],
        links: [{ kind: 'contains', direction: 'out', count: 3, rows: [{ id: 'Message-1', type: 'Message', title: 'Hello' }] }],
        ...besides,
      }
    : null;

const start = () =>
  fakeFeature<ViewsOf<DeveloperFeature>, FeatureAsks<DeveloperFeature>>({
    views: { rows: rowsOf, row: rowOf },
    commands: {
      deleteRow: () => {
        total -= 1;
        feature.changed();
        return true;
      },
      rowAsJson: ({ id }) => (rowOf({ id }) ? `{"id":"${id}"}` : null),
    },
  });

beforeEach(() => {
  total = 250;
  problem = searched = undefined;
  besides = {};
  copied = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text: string) => void copied.push(text) },
  });
  prompts = fakePrompts({ confirm: () => answer });
  answer = true;
  feature = start();
  stop = startFeTestRuntime({ client: feature.client, prompts });
});
afterEach(() => {
  unmountAll();
  stop();
  vi.useRealTimers();
});
let answer: boolean;

/** The view as the page has it: where it goes is where it is */
async function view(place: Partial<RowsPlace> = {}) {
  const went: [changes: Partial<RowsPlace>, isReplaced: boolean][] = [];
  const props = reactive({
    place: { type: 'Thread', ...place } as RowsPlace,
    isType: (name: string) => ['Thread', 'Message'].includes(name),
    onGo(changes: Partial<RowsPlace>, options?: { replace: boolean }) {
      went.push([changes, options?.replace ?? false]);
      props.place = { ...props.place, ...changes };
    },
  });
  const root = await mount(RowsView, props);
  await settle();
  return {
    root,
    props,
    went,
    text: () => root.textContent!.replace(/\s+/g, ' ').trim(),
    ids: () => [...root.querySelectorAll('tbody tr')].map((row) => row.textContent!.trim()),
  };
}

/** Types, and waits as long as `pause` after it, in ms */
async function search(text: string, pause: number) {
  const box = byRole('searchbox', 'Find rows of Thread') as HTMLInputElement;
  box.value = text;
  box.dispatchEvent(new Event('input', { bubbles: true }));
  await vi.advanceTimersByTimeAsync(pause);
}

describe('which rows are shown', () => {
  it('is a page of them at a time, and what was typed once a person pauses', async () => {
    const { went, ids } = await view();
    expect(feature.read.rows).toEqual({ type: 'Thread', from: 0, count: 100 });
    expect(ids()).toHaveLength(100);
    byRole('button', 'Next rows').click();
    await settle();
    expect(ids()[0]).toBe('Thread-100');

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await search('hel', 50);
    await search('hello', 50);
    expect(went, 'nothing before the pause').toEqual([[{ from: 100 }, false]]);
    await vi.advanceTimersByTimeAsync(300);
    // Going back leads to where the page was before anything was typed, not through each word
    expect(went.slice(1)).toEqual([[{ filter: 'hello', from: undefined }, true]]);
    expect(feature.read.rows).toEqual({ type: 'Thread', filter: 'hello', from: 0, count: 100 });
  });

  it('follows where the page is: the words of a place it is back at are in the field', async () => {
    const { props, went } = await view({ filter: 'hello' });
    const box = byRole('searchbox', 'Find rows of Thread') as HTMLInputElement;
    expect(box.value).toBe('hello');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    props.place = { type: 'Thread' };
    await vi.advanceTimersByTimeAsync(300);
    expect([box.value, went]).toEqual(['', []]);
  });

  it('are those of the last page there is, when that one lost its rows', async () => {
    total = 201;
    const { went, ids } = await view({ from: 200 });
    expect(ids()).toEqual(['Thread-200']);
    total = 200;
    feature.changed();
    await settle();
    expect(went).toEqual([[{ from: 100 }, true]]);
    expect(ids()[0]).toBe('Thread-100');
  });

  it('are the first ones again in another order, and in the trash', async () => {
    await view({ from: 100 });
    byRole('button', 'id').click();
    await settle();
    expect(feature.read.rows).toEqual({ type: 'Thread', sort: { by: 'id' }, from: 0, count: 100 });
    byRole('button', 'Next rows').click();
    await settle();
    byRole('checkbox', 'In the trash').click();
    await settle();
    expect(feature.read.rows).toEqual({ type: 'Thread', sort: { by: 'id' }, isInTrash: true, from: 0, count: 100 });
  });

  it('are not all that have the words when there were too many to look through, which it says', async () => {
    const { text } = await view({ filter: 'hello' });
    expect(text()).not.toContain('Looked through');
    searched = 20_000;
    feature.changed();
    await settle();
    expect(text()).toContain('Looked through the first 20,000.');
  });

  it('says why there are none', async () => {
    total = 0;
    const { props, text } = await view();
    expect(text()).toContain('There are none yet');
    props.place = { type: 'Thread', filter: 'hello' };
    await settle();
    expect(text()).toContain('Nothing matches “hello”');
    props.place = { type: 'Thread', isInTrash: true };
    await settle();
    expect(text()).toContain('Nothing in the trash');
    unmountAll();
    expect((await view({ type: 'Gone' })).text()).toContain('There is no type Gone');
    unmountAll();
    problem = 'the disk gave out';
    expect((await view()).text()).toContain('the disk gave out');
  });
});

describe('a row beside the table', () => {
  it('is the one that was pressed, then the one it leads to, with the table as it was', async () => {
    const { root, went, ids } = await view();
    root.querySelectorAll('tbody tr')[3]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    const details = () => root.querySelector('section')!;
    expect(details().textContent).toContain('Name of Thread-3');
    expect(root.querySelector('[aria-selected="true"]')!.textContent).toContain('Thread-3');

    expect(details().textContent, 'not all it leads to').toContain('and 2 more');
    [...details().querySelectorAll('button')].find((button) => button.textContent!.includes('Hello'))!.click();
    await settle();
    expect(went).toEqual([
      [{ id: 'Thread-3' }, false],
      [{ id: 'Message-1' }, false],
    ]);
    expect(ids()).toHaveLength(100);
    byRole('button', 'Close').click();
    await settle();
    expect(root.querySelector('section')).toBeNull();
  });

  it('says what of it is in the trash, and of what only the start is shown', async () => {
    besides = {
      isInTrash: true,
      roles: ['root_flow'],
      fields: [{ name: 'content', value: 'Once upon a time', size: 90_000 }],
      links: [{ kind: 'contains', direction: 'in', count: 1, rows: [{ id: 'Thread-2', type: 'Thread', isInTrash: true, weight: 7 }] }],
    };
    const { root } = await view({ id: 'Thread-3' });
    const [about, links] = [root.querySelector('section dl')!, root.querySelector('section ul')!];
    expect(about.previousElementSibling!.textContent).toBe('In the trashroot_flow');
    expect(about.textContent).toContain('The start of 90,000 characters.');
    expect(links.textContent!.replace(/\s+/g, ' ')).toContain('Thread-2In the trash7');
  });

  it('is copied whole, and says so when it is gone by then', async () => {
    await view({ id: 'Thread-3' });
    byRole('button', 'Copy as JSON').click();
    byRole('button', 'Copy the ID').click();
    await settle();
    expect(copied.toSorted()).toEqual(['Thread-3', '{"id":"Thread-3"}']);
    total = 0;
    byRole('button', 'Copy as JSON').click();
    await settle();
    expect(copied).toHaveLength(2);
    expect(prompts.notices.at(-1)).toMatchObject({ kind: 'error', text: 'Thread-3 was deleted.' });

    navigator.clipboard.writeText = () => Promise.reject(new Error('The window has no focus'));
    byRole('button', 'Copy the ID').click();
    await settle();
    expect(prompts.notices.at(-1)).toMatchObject({ kind: 'error', text: 'The window has no focus' });
  });

  it('is deleted once a person says so, and is no longer there to be looked at', async () => {
    const { root, went } = await view({ id: 'Thread-3' });
    answer = false;
    byRole('button', 'Delete this row').click();
    await settle();
    expect(prompts.confirmations).toMatchObject([
      { title: 'Delete Thread-3?', danger: true, text: expect.stringContaining("can't be undone") },
    ]);
    expect(feature.asked).toEqual([]);

    answer = true;
    byRole('button', 'Delete this row').click();
    await settle();
    expect(feature.asked).toEqual([['deleteRow', { id: 'Thread-3' }]]);
    // Going back does not lead to a row that is gone
    expect(went).toEqual([[{ id: undefined }, true]]);
    expect(root.querySelector('section')).toBeNull();
  });

  it('stays when another one is deleted from the table', async () => {
    const { root, went } = await view({ id: 'Thread-3' });
    root.querySelectorAll('tbody tr')[5]!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await settle();
    byRole('menuitem', 'Delete…').click();
    await settle();
    expect(feature.asked).toEqual([['deleteRow', { id: 'Thread-5' }]]);
    expect(went).toEqual([]);
    expect(root.querySelector('section')!.textContent).toContain('Name of Thread-3');
  });
});
