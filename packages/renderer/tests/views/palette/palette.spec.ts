// The palette as a person uses it: what they type, what is listed for it as the answers come, and what Enter chooses.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import type { SearchHit } from '@apackdev/sdk/define';
import { byRole, mount, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import type { AskSource, SearchSource, WindowCommand } from '@apackdev/host/fe';
import Palette from '@/views/palette/Palette.vue';

const PAGES: SearchSource = { ref: 'core/pages', label: 'Pages' };
const THREADS: SearchSource = { ref: 'core/threads', label: 'Threads' };
const command = (title: string, more: Partial<WindowCommand> = {}): WindowCommand => ({
  id: title,
  key: `core/code/${title}`,
  title,
  surface: 'core/code',
  label: 'Code',
  event: { type: title },
  ...more,
});

let opener: HTMLElement;
beforeEach(() => {
  opener = document.body.appendChild(document.createElement('button'));
  opener.focus();
});
afterEach(unmountAll);

/** A palette over two features that answer when the test says so */
async function open(given: Record<string, unknown> = {}) {
  const asks: { ref: string; text: string; limit: number; signal: AbortSignal; settle(outcome: Awaited<ReturnType<AskSource>>): void }[] =
    [];
  const ask: AskSource = ({ ref }, query, signal) => new Promise((resolve) => asks.push({ ref, ...query, signal, settle: resolve }));
  const [chosen, closed] = [vi.fn(), vi.fn()];
  await mount(Palette, {
    commands: [command('Save', { shortcut: 'cmd+s' }), command('New terminal')],
    surfaces: [PAGES],
    open: 'core/code',
    attention: [],
    sources: [PAGES, THREADS],
    ask,
    weight: () => 0,
    onChoose: chosen,
    onClose: closed,
    ...given,
  });
  await settle();
  const answer = async (source: SearchSource, outcome: Awaited<ReturnType<AskSource>>) => {
    asks.findLast(({ ref }) => ref === source.ref)!.settle(outcome);
    await settle();
  };
  return {
    asks,
    chosen,
    closed,
    find: (source: SearchSource, ...titles: string[]) =>
      answer(source, { ok: true, value: titles.map((title): SearchHit => ({ id: title, title, open: { type: 'OPEN', title } })) }),
    fail: (source: SearchSource, message: string) => answer(source, { ok: false, failure: { message } }),
  };
}

const field = () => byRole('combobox', 'Search everything') as HTMLInputElement;
async function type(text: string) {
  field().value = text;
  field().dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}
const listed = () =>
  Array.from(document.querySelectorAll('[role="group"]')).map((group) => {
    const label = document.getElementById(group.getAttribute('aria-labelledby')!)!.textContent;
    return `${label}: ${Array.from(group.querySelectorAll('[role="option"]'), (row) => row.getAttribute('aria-label')).join(' | ')}`;
  });
/** The row a screen reader is on, which is the one that is drawn as selected */
const selected = () => {
  const [row, ...others] = document.querySelectorAll('[role="option"][aria-selected="true"]');
  expect(others).toEqual([]);
  expect(field().getAttribute('aria-activedescendant')).toBe(row?.id ?? null);
  return row?.getAttribute('aria-label');
};
const said = () => document.querySelector('[role="status"]')!.textContent;

it('opens in its field over what can be done, and Enter does what is selected', async () => {
  const { chosen } = await open();
  expect(document.activeElement).toBe(field());
  expect(listed()).toEqual(['Code: Save | New terminal', 'Surfaces: Go to Pages']);
  expect(selected()).toBe('Save');
  await press('ArrowDown');
  await press('ArrowDown');
  expect(selected()).toBe('Go to Pages');
  await press('ArrowUp');
  await press('Enter');
  expect(chosen).toHaveBeenCalledExactlyOnceWith({ kind: 'command', command: expect.objectContaining({ key: 'core/code/New terminal' }) });
});

it('shows the keys of a command, to a screen reader too', async () => {
  await open();
  expect(byRole('option', 'Save').querySelectorAll('kbd')).toHaveLength(2);
  expect(byRole('option', 'Save').getAttribute('aria-keyshortcuts')).toMatch(/^(Meta|Control)\+S$/);
});

it('asks every feature at once and lists each as it answers, with nothing else under Enter than what was selected', async () => {
  const { asks, find, chosen } = await open();
  await type('plan');
  expect(asks.map(({ ref, text }) => [ref, text])).toEqual([
    ['core/pages', 'plan'],
    ['core/threads', 'plan'],
  ]);
  expect(listed()).toEqual([]);
  expect(said()).toBe('');

  await find(THREADS, 'The plan', 'Planning');
  expect(listed()).toEqual(['Threads: The plan | Planning']);
  await find(PAGES, 'Plan B');
  expect(listed()).toEqual(['Pages: Plan B', 'Threads: The plan | Planning']);
  expect(said()).toBe('3 results');
  expect(selected()).toBe('The plan');
  await press('Enter');
  expect(chosen.mock.lastCall![0]).toMatchObject({ kind: 'hit', source: THREADS, hit: { id: 'The plan' } });
});

it('marks what was typed, and what a feature says it found instead', async () => {
  const { asks } = await open();
  await type('note');
  const hits: SearchHit[] = [
    { id: '1', title: 'A note', open: { type: 'OPEN' } },
    { id: '2', title: 'Meeting', detail: 'we noted it', detailMarks: [[3, 8]], open: { type: 'OPEN' } },
  ];
  asks[0]!.settle({ ok: true, value: hits });
  await settle();
  expect(Array.from(document.querySelectorAll('mark'), (mark) => mark.textContent)).toEqual(['note', 'noted']);
});

it('names a feature that could not look, beside what the others found', async () => {
  const { find, fail } = await open();
  await type('plan');
  await fail(PAGES, 'The index is being built');
  await find(THREADS, 'The plan');
  expect(listed()).toEqual(['Threads: The plan']);
  expect(document.querySelector('ul')!.textContent).toBe('Pages could not be searched: The index is being built');
});

it('says that nothing was found, once nobody looks any more', async () => {
  const { find } = await open();
  await type('zebra');
  expect(document.body.textContent).not.toContain('Nothing found');
  await find(PAGES);
  await find(THREADS);
  expect(said()).toBe('Nothing found for “zebra”');
  expect(selected()).toBeUndefined();
  expect(await press('Enter')).toBe(false);
});

it('is narrowed to what can be done by a “>”, and no more by Backspace', async () => {
  const { asks } = await open();
  await type('>');
  expect(field().value).toBe('');
  await type('new');
  expect(listed()).toEqual(['Commands: New terminal, Code']);
  expect(asks).toEqual([]);

  await type('');
  await press('Backspace');
  await type('new');
  expect(asks.map(({ ref }) => ref)).toEqual(['core/pages', 'core/threads']);
});

it('lists more of one feature, and everything again with the button beside its name', async () => {
  const { asks, find, chosen } = await open();
  await type('p');
  await find(PAGES, 'p1', 'p2', 'p3', 'p4', 'p5', 'p6');
  byRole('option', 'More in Pages').click();
  await nextTick();
  expect(chosen).not.toHaveBeenCalled();
  expect(asks.at(-1)).toMatchObject({ ref: 'core/pages', text: 'p' });
  expect(asks.at(-1)!.limit).toBeGreaterThan(asks[0]!.limit);
  expect(listed()).toEqual(['Pages: p1 | p2 | p3 | p4 | p5 | p6']);

  byRole('button', 'Search everything, not only Pages').click();
  await nextTick();
  expect(document.activeElement).toBe(field());
  expect(asks.at(-1)!.ref).toBe('core/threads');
});

it('opens narrowed to one feature, with what that one was used for last', async () => {
  const { asks, find } = await open({ startWithin: PAGES });
  expect(asks.map(({ ref, text }) => [ref, text])).toEqual([['core/pages', '']]);
  expect(field().placeholder).toBe('Search Pages');
  await find(PAGES, 'Yesterday');
  expect(listed()).toEqual(['Pages: Yesterday']);
});

it('goes by the pointer too, which leaves the focus in the field', async () => {
  const { chosen } = await open();
  const row = byRole('option', 'New terminal');
  row.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
  await nextTick();
  expect(selected()).toBe('New terminal');
  expect(row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))).toBe(false);
  row.click();
  expect(chosen).toHaveBeenCalledOnce();
});

it('leaves a shortcut and the keys of a composition alone', async () => {
  const { chosen } = await open();
  expect(await press('ArrowDown', { altKey: true, metaKey: true })).toBe(true);
  field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
  expect(selected()).toBe('Save');
  expect(chosen).not.toHaveBeenCalled();
});

it('closes with Escape, and tells whoever still looks that nobody waits', async () => {
  const { asks, closed } = await open();
  await type('plan');
  await press('Escape');
  expect(closed).toHaveBeenCalledOnce();
  unmountAll();
  expect(asks.every(({ signal }) => signal.aborted)).toBe(true);
});
