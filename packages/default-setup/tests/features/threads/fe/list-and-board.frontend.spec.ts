// The pages with all the threads, the list and the board, and the header both have: what they leave out, and how a thread
// gets another status by being moved
import {
  choose,
  closeMenu,
  drag,
  leaveNothing,
  menuOf,
  names,
  openThreads,
  row,
  stored,
  thread,
  writeIn,
} from '../../../_support/threads-window.ts';
import { settles } from '@apackdev/sdk/testing';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import { afterEach, describe, expect, it } from 'vitest';
import { defineComponent, h } from 'vue';
import Board from '#features/threads/fe/canvas/kanban.vue';
import List from '#features/threads/fe/canvas/list.vue';
import { useState } from '#generated/fe.ts';
import { settingsOf } from '#generated/settings.ts';
import { announced, button, press } from '../../../_support/page.ts';

afterEach(leaveNothing);

const lists = (expected: string[]) => settles(() => expect(names()).toEqual(expected));
const search = () => byRole('searchbox', 'Search threads') as HTMLInputElement;

/** Turns these on or off in the header's menu, one after another */
async function filterBy(...labels: string[]) {
  button('Filter').click();
  await settle();
  for (const label of labels) await choose(label);
  await closeMenu();
}

describe('the list', () => {
  it('has the threads under no other at first, the pinned ones before the rest, and all of them once that is asked', async () => {
    const parent = thread('Parent');
    thread('Child', { under: parent });
    thread('Kept', { pinned: true });
    thread('Last');
    await openThreads(List);
    await lists(['Kept', 'Last', 'Parent']);
    await filterBy('Hide child threads');
    await lists(['Kept', 'Last', 'Child', 'Parent']);
  });

  it('starts as the settings say, and follows them when they are changed', async () => {
    const parent = thread('Parent');
    thread('Child', { under: parent });
    settingsOf('threads').set({ path: ['showOnlyRootThreads'], value: false });
    await openThreads(List);
    await lists(['Child', 'Parent']);
    settingsOf('threads').set({ path: ['showOnlyRootThreads'], value: true });
    await lists(['Parent']);
  });

  it('leaves out what isn’t of what was chosen, says how much that is, and shows all again', async () => {
    await openThreads(List);
    thread('Plan', { status: 'Open', tags: ['work'], turn: 'running' });
    thread('Holiday', { status: 'Open', tags: ['home'] });
    thread('Release', { status: 'Done', tags: ['work'] });
    await filterBy('Open');
    await lists(['Holiday', 'Plan']);
    // A tag that only threads have is there to choose too
    await filterBy('home');
    await lists(['Holiday']);
    await filterBy('home', 'Working');
    await lists(['Plan']);
    button('Clear filters (2)').click();
    await lists(['Release', 'Holiday', 'Plan']);
  });

  it('finds threads by their name, and says so where none has it', async () => {
    thread('Plan');
    thread('Holiday');
    await openThreads(List);
    await writeIn(search(), 'holi');
    await lists(['Holiday']);
    expect(document.querySelector('mark')?.textContent).toBe('Holi');
    await writeIn(search(), 'nowhere');
    await settles(() => expect(document.body.textContent).toContain('No matching threads'));
    button('Clear filters').click();
    await lists(['Holiday', 'Plan']);
    expect(search().value, 'and the box is empty again').toBe('');
  });

  it('offers the threads under others where there are no more than those', async () => {
    const away = thread('Away', { archived: true });
    thread('Child', { under: away });
    await openThreads(List);
    await settles(() => button('Show child threads').click());
    await lists(['Child']);
  });

  it('is the archive’s once that is asked for, wherever a thread stands, and can be left again', async () => {
    const parent = thread('Parent');
    thread('Away', { archived: true, under: parent });
    await openThreads(List);
    await filterBy('Archived threads');
    await lists(['Away']);
    button('Hide archived threads').click();
    await lists(['Parent']);
  });

  it('asks before a thread is archived, by the button of its row and by its menu, but where the settings say not to', async () => {
    const ids = [thread('One'), thread('Two')];
    const { prompts } = await openThreads(List);
    await lists(['Two', 'One']);
    const inRow = async (label: string) => (await row('One')).querySelector<HTMLElement>(`[aria-label="${label}"]`);
    (await inRow('Archive…'))!.click();
    await settle();
    expect(prompts.confirmations).toMatchObject([{ title: 'Archive “One”?' }]);
    expect(names(), 'the person backed out').toEqual(['Two', 'One']);

    settingsOf('threads').set({ path: ['skipArchiveConfirm'], value: true });
    await settles(async () => (await inRow('Archive'))!.click());
    await lists(['Two']);
    await menuOf(await row('Two'));
    await choose('Archive');
    await lists([]);
    expect(ids.map((id) => stored(id).archived)).toEqual([true, true]);
    expect(prompts.confirmations).toHaveLength(1);
  });

  it('says that there are none, and leads to the form of a new one', async () => {
    const { view } = await openThreads(List);
    await settles(() => expect(document.body.textContent).toContain('No threads yet'));
    await filterBy('Archived threads');
    await settles(() => expect(document.body.textContent).toContain('No archived threads'));
    button('New thread').click();
    expect(view()).toBe('create');
  });

  it.each([
    [true, 'dashboard'],
    [false, 'view'],
  ])('opens a thread as the settings say, clickToChat: %s', async (value, opened) => {
    thread('Plan');
    settingsOf('threads').set({ path: ['clickToChat'], value });
    const { view } = await openThreads(List);
    expect(view(), 'the chat that is open doesn’t take the page over').toBe('list');
    (await row('Plan')).click();
    await settles(() => expect(view()).toBe(opened));
  });

  it('selects several, which a press beside them lets go', async () => {
    thread('One');
    thread('Two');
    await openThreads(List);
    const selected = () => Array.from(document.querySelectorAll('[role="treeitem"][aria-selected="true"]')).length;
    (await row('One')).dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
    (await row('Two')).dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
    await settles(() => expect(selected()).toBe(2));
    document.querySelector<HTMLElement>('[role="tree"]')!.parentElement!.click();
    await settles(() => expect(selected()).toBe(0));
  });
});

describe('the views', () => {
  it('are chosen in the header, and the one that was left is there at the next start', async () => {
    const { view, close } = await openThreads(List);
    await settles(() => expect(view()).toBe('list'));
    byRole('radio', 'Board').click();
    await settles(() => expect(view()).toBe('kanban'));
    await close();
    const { view: again } = await openThreads(List);
    expect(again()).toBe('kanban');
  });

  it('look for the same, though it was typed as another was opened', async () => {
    thread('Plan');
    thread('Holiday');
    const ofTheWindow = defineComponent(() => {
      const { state } = useState('threads');
      return () => h(state.value.at === 'kanban' ? Board : List);
    });
    await openThreads(ofTheWindow);
    await lists(['Holiday', 'Plan']);
    await writeIn(search(), 'holi');
    byRole('radio', 'Board').click();
    await settles(() => expect(document.querySelector('section')).not.toBeNull());
    expect(search().value).toBe('holi');
    await lists(['Holiday']);
  });
});

describe('the board', () => {
  const columns = () =>
    Array.from(document.querySelectorAll('section'), (section) => [
      section.getAttribute('aria-label'),
      ...Array.from(section.querySelectorAll('[role="treeitem"] .truncate:first-child'), (name) => name.textContent),
    ]);
  const column = (status: string) => document.querySelector<HTMLElement>(`section[aria-label="${status}"]`)!;
  const stands = (expected: string[][]) => settles(() => expect(columns()).toEqual(expected));

  it('has a column for each status, the first with the threads whose status is gone, and those under others too', async () => {
    const plan = thread('Plan', { status: 'Open' });
    thread('Task', { status: 'Done', under: plan });
    thread('Forgotten', { status: 'Someday' });
    thread('Idea');
    await openThreads(Board);
    await stands([['Backlog', 'Idea', 'Forgotten'], ['Open', 'Plan'], ['In Progress'], ['In Review'], ['Done', 'Task']]);
    expect(column('Backlog').querySelector('h2')?.textContent).toMatch(/Backlog\s*2/);

    await filterBy('Backlog', 'Done');
    await stands([['Backlog', 'Idea'], ['Open'], ['In Progress'], ['In Review'], ['Done', 'Task']]);
  });

  it('gives a thread the status of the column it is put in', async () => {
    const id = thread('Plan');
    thread('Idea');
    await openThreads(Board);
    await drag(await row('Plan'), column('Done').querySelector('h2')!);
    await settles(() => expect(stored(id).status).toBe('Done'));
    await stands([['Backlog', 'Idea'], ['Open'], ['In Progress'], ['In Review'], ['Done', 'Plan']]);
  });

  it('moves one with Alt and an arrow, tells where it is now, and the keys stay on it', async () => {
    const id = thread('Plan');
    thread('Idea');
    await openThreads(Board);
    (await row('Plan')).click();
    column('Backlog').querySelector<HTMLElement>('[role="tree"]')!.focus();
    await press('ArrowRight', { altKey: true });
    await settles(() => expect(stored(id).status).toBe('Open'));
    await settles(() => expect(announced()).toBe('Plan, Open'));
    expect(document.activeElement?.closest('section')?.getAttribute('aria-label')).toBe('Open');
    await press('ArrowRight', { altKey: true });
    await settles(() => expect(announced()).toBe('Plan, In Progress'));
    expect(stored(id).status).toBe('In Progress');
  });
});
