// A list of threads as a person uses it, wherever it is: what a row says, and what can be done to a thread from it
import {
  choose,
  closeMenu,
  drag,
  leaveNothing,
  menuOf,
  nameField,
  names,
  offered,
  openThreads,
  row,
  stored,
  thread,
  writeIn,
} from '../../../_support/threads-window.ts';
import { settles, takeSystemErrors } from '@apackdev/sdk/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, shallowReactive } from 'vue';
import ThreadList from '#features/threads/fe/components/ThreadList.vue';
import { useThreads } from '#features/threads/fe/composables/useThreads.ts';
import type { ThreadListArgs } from '#features/threads/be/thread-list.ts';
import { threadQueries, threadCommands } from '#features/threads/be/repository/index.ts';
import { focused, press } from '../../../_support/page.ts';

afterEach(leaveNothing);

/** A list over the view, as every place draws one */
const listOf = (args: ThreadListArgs = { order: 'created' }, step = 50) =>
  defineComponent({
    inheritAttrs: false,
    setup: (_props, { attrs }) => {
      const list = useThreads(() => args, step);
      return () => h(ThreadList, { label: 'Threads', items: list.threads.value, hasMore: list.hasMore.value, onMore: list.more, ...attrs });
    },
  });

it('says that there are none once they are read, and not before', async () => {
  const view: { data?: unknown } = shallowReactive({ data: undefined });
  await openThreads(defineComponent(() => () => h(ThreadList, { label: 'Threads', items: [], view }, { empty: () => 'No threads yet' })));
  expect(document.body.textContent).toContain('Loading the threads');
  expect(document.body.textContent).not.toContain('No threads yet');
  view.data = [];
  await settles(() => expect(document.body.textContent).toContain('No threads yet'));
});

const linksOf = (id: Parameters<typeof stored>[0]) => threadQueries.linkedThreads(id).map(({ relation, topic }) => `${relation} ${topic}`);

describe('a row', () => {
  it('says what goes on in the thread, its tags and its status, and is marked while it is the one that is open', async () => {
    const { send } = await openThreads(listOf());
    const id = thread('Release', { tags: ['work', 'soon', 'big', 'late'], status: 'Open', turn: 'running' });
    thread('Sign-in');
    const release = await row('Release');
    expect(release.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Working');
    expect(release.textContent).toContain('Open');
    expect(release.textContent, 'the first three tags, and how many more').toMatch(/work.*soon.*big.*\+1/);

    send({ type: 'OPEN_THREAD_CHAT', threadId: id });
    await settles(async () => expect((await row('Release')).getAttribute('aria-current')).toBe('true'));
    expect((await row('Sign-in')).hasAttribute('aria-current')).toBe(false);
  });

  it('opens the chat or the details, and offers the other', async () => {
    const id = thread('Release');
    const onChat = vi.fn();
    const { view } = await openThreads(listOf(), { onChat });
    (await row('Release')).click();
    expect(onChat).toHaveBeenCalledWith(id);

    (await row('Release')).querySelector<HTMLElement>('[aria-label="Open details"]')!.click();
    await settles(() => expect(view()).toBe('view'));
  });
});

describe('the name of a thread', () => {
  it('is edited where it is, with F2 or from the menu, and kept with Enter', async () => {
    const id = thread('Relase');
    await openThreads(listOf());
    (await row('Relase')).click();
    document.querySelector<HTMLElement>('[role="tree"]')!.focus();
    await press('F2');
    await writeIn(nameField(), 'Release');
    await press('Enter');
    await row('Release');
    expect(stored(id).topic).toBe('Release');
    expect(focused(), 'the keys go on from the list').toBe('Threads');

    await menuOf(await row('Release'));
    await choose('Rename');
    await writeIn(nameField(), 'Something else');
    await press('Escape');
    expect(names()).toEqual(['Release']);
    expect(stored(id).topic).toBe('Release');
  });

  it('stays, and the person is told why, when it can’t be changed', async () => {
    const id = thread('Release');
    const { prompts } = await openThreads(listOf());
    await menuOf(await row('Release'));
    await choose('Rename');
    vi.spyOn(threadCommands, 'update').mockImplementation(() => {
      throw new Error('The disk is full');
    });
    await writeIn(nameField(), 'Renamed');
    await press('Enter');
    await settles(() => expect(prompts.notices).toMatchObject([{ kind: 'error', title: "Couldn't rename “Release”" }]));
    expect(stored(id).topic).toBe('Release');
    takeSystemErrors();
  });
});

describe('the menu of a thread', () => {
  it('offers what applies to it', async () => {
    thread('Plain');
    thread('Kept', { pinned: true });
    thread('Old', { archived: true });
    await openThreads(listOf());
    const always = ['Open chat', 'Open details', 'Open artifacts', 'Rename', 'Status', 'Copy short code'];
    expect(await menuOf(await row('Plain'))).toEqual([...always, 'Pin', 'Archive…', 'Delete…']);
    await closeMenu();
    expect(await menuOf(await row('Kept')), 'a pinned one is neither put away nor deleted').toEqual([...always, 'Unpin']);
    await closeMenu();
    expect(await menuOf(await row('Old'))).toEqual([...always, 'Unarchive', 'Delete…']);
  });

  it('is about all that are selected, when it is opened on one of them', async () => {
    const [a, b] = [thread('A'), thread('B'), thread('C')];
    await openThreads(listOf(), { multiple: true });
    (await row('A')).click();
    (await row('B')).dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
    await vi.waitFor(async () => expect((await row('B')).getAttribute('aria-selected')).toBe('true'));
    expect(await menuOf(await row('A'))).toEqual(['Status', 'Copy short codes', 'Pin', 'Archive…', 'Delete…']);
    await choose('Status', 'Done');
    await settles(() => expect([stored(a).status, stored(b).status]).toEqual(['Done', 'Done']));

    expect(await menuOf(await row('C')), 'on another it is about that one').toContain('Rename');
  });

  it('copies short codes, one to a line, and says so where the clipboard takes none', async () => {
    const codes = [thread('A'), thread('B')].map((id) => stored(id).shortCode);
    const { prompts } = await openThreads(listOf(), { multiple: true });
    const writeText = vi.fn<Clipboard['writeText']>().mockResolvedValue();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    (await row('A')).click();
    (await row('B')).dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
    await menuOf(await row('A'));
    await choose('Copy short codes');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(codes.toReversed().join('\n'));
    expect(prompts.notices).toEqual([]);

    writeText.mockRejectedValue(new Error('Write permission denied.'));
    (await row('A')).click();
    await menuOf(await row('A'));
    await choose('Copy short code');
    await settles(() =>
      expect(prompts.notices).toMatchObject([
        { kind: 'error', title: "Couldn't copy the short code of “A”", text: 'Write permission denied.' },
      ]),
    );
  });

  it('pins, archives once that is asked, and deletes once the person is sure', async () => {
    const id = thread('Release');
    const answers = { confirm: false };
    const { prompts } = await openThreads(listOf({ filter: { archived: false } }), {}, { confirm: () => answers.confirm });
    await menuOf(await row('Release'));
    await choose('Pin');
    await settles(() => expect(stored(id).pinned).toBe(true));
    await menuOf(await row('Release'));
    await choose('Unpin');
    await settles(() => expect(stored(id).pinned).toBe(false));

    await menuOf(await row('Release'));
    await choose('Archive…');
    expect(prompts.confirmations.at(-1)).toMatchObject({ title: 'Archive “Release”?' });
    expect(stored(id).archived, 'they backed out').not.toBe(true);
    await menuOf(await row('Release'));
    await choose('Delete…');
    expect(prompts.confirmations.at(-1)).toMatchObject({ title: 'Delete “Release”?', danger: true });
    expect(names()).toEqual(['Release']);

    answers.confirm = true;
    await menuOf(await row('Release'));
    await choose('Delete…');
    await settles(() => expect(names()).toEqual([]));
    expect(threadQueries.byId(id)).toBeFalsy();
  });
});

describe('a heading between threads', () => {
  /** The list with all its threads under one */
  const underHeading = defineComponent({
    inheritAttrs: false,
    setup: (_props, { attrs }) => {
      const { threads } = useThreads(() => ({ order: 'created' }), 50);
      return () => h(ThreadList, { label: 'Threads', items: [{ id: 'work', name: 'Work', items: threads.value }], ...attrs });
    },
  });

  it('is no thread to delete, by itself or where it is selected with some', async () => {
    thread('One');
    thread('Two');
    const { prompts } = await openThreads(underHeading, { multiple: true }, { confirm: true });
    (await row('Work')).click();
    await settles(() => expect(names()).toEqual(['Work', 'Two', 'One']));
    document.querySelector<HTMLElement>('[role="tree"]')!.focus();
    await press('Delete');
    await press('Backspace');
    expect(prompts.confirmations).toEqual([]);

    await press('a', { metaKey: true });
    expect((await row('Work')).getAttribute('aria-selected')).toBe('true');
    await press('Delete');
    expect(prompts.confirmations).toMatchObject([{ title: 'Delete 2 threads?' }]);
    await settles(() => expect(names()).toEqual(['Work']));
  });
});

describe('threads that stand under each other', () => {
  it('are put there by dragging one onto another, or from the menu, all that are selected', async () => {
    const [parent] = [thread('Parent'), thread('One'), thread('Two'), thread('Three')];
    await openThreads(listOf(), { multiple: true, nests: true });
    await drag(await row('One'), await row('Parent'));
    await settles(() => expect(linksOf(parent)).toEqual(['parent_of One']));

    (await row('Two')).click();
    (await row('Three')).dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
    await menuOf(await row('Two'));
    await choose('Move under', 'Parent');
    await settles(() => expect(linksOf(parent).toSorted()).toEqual(['parent_of One', 'parent_of Three', 'parent_of Two']));
  });
});

it('shows more threads when it is asked for them, and says there are no more by not offering it', async () => {
  for (const topic of ['One', 'Two', 'Three']) thread(topic);
  await openThreads(listOf({ order: 'created' }, 2));
  await settles(() => expect(names()).toEqual(['Three', 'Two']));
  const more = () => Array.from(document.querySelectorAll('button')).find(({ textContent }) => textContent?.trim() === 'Show more');
  more()!.click();
  await settles(() => expect(names()).toEqual(['Three', 'Two', 'One']));
  expect(more()).toBeUndefined();
  expect(offered()).toEqual([]);
});
