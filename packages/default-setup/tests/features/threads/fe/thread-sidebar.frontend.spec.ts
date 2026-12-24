// The sidebar of the chat as a person uses it: every thread under its heading, the archive, and the search over all of them
import {
  choose,
  leaveNothing,
  menuOf,
  nameField,
  names,
  openThreads,
  row,
  stored,
  thread,
  writeIn,
} from '../../../_support/threads-window.ts';
import { settles, takeSystemErrors } from '@apackdev/sdk/testing';
import { byRole } from '@apackdev/sdk/testing/fe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ThreadSidebar from '#features/threads/fe/chat/thread-sidebar.vue';
import { chatCommands, chatQueries } from '#features/threads/be/repository/index.ts';
import { button, focused, press } from '../../../_support/page.ts';

afterEach(leaveNothing);

const lists = (expected: string[]) => settles(() => expect(names()).toEqual(expected));
const usedNow = () => ({ lastVisitedTimestamp: Date.now() });

describe('the threads beside the chat', () => {
  it('stand under headings, which are shut at first and stay as they are left', async () => {
    const old = thread('Old');
    thread('Kept', { pinned: true });
    thread('Open', usedNow());
    const onOpen = vi.fn();
    const { send } = await openThreads(ThreadSidebar, { onOpen });
    await lists(['Pinned', 'Today', 'Older']);
    (await row('Older')).click();
    await lists(['Pinned', 'Today', 'Older', 'Old']);
    (await row('Old')).click();
    expect(onOpen).toHaveBeenCalledWith({ type: 'OPEN_THREAD_CHAT', threadId: old });

    send({ type: 'OPEN_THREAD_CHAT', threadId: old });
    await lists(['Pinned', 'Today']);
    (await row('Today')).click();
    await lists(['Pinned', 'Today', 'Old', 'Open']);
    expect((await row('Old')).getAttribute('aria-current'), 'the one that is open').toBe('true');
  });

  it('are renamed where they are, from their menu', async () => {
    const id = thread('Relase', usedNow());
    await openThreads(ThreadSidebar);
    (await row('Today')).click();
    await menuOf(await row('Relase'));
    await choose('Rename');
    expect(document.activeElement).toBe(nameField());
    await writeIn(nameField(), 'Release');
    await press('Enter');
    await lists(['Today', 'Release']);
    expect(stored(id).topic).toBe('Release');
    expect(focused(), 'the keys go on from the list').toBe('Threads');
  });

  it('go in a group of the tabs, a new one or one there is, and out of it again', async () => {
    thread('One', usedNow());
    thread('Two', usedNow());
    const { prompts } = await openThreads(ThreadSidebar, {}, { ask: 'Reviews' });
    (await row('Today')).click();
    await menuOf(await row('One'));
    await choose('Add to group', 'New group…');
    expect(prompts.questions).toMatchObject([{ title: 'New group' }]);
    await lists(['Reviews', 'Today', 'Two']);
    await menuOf(await row('Two'));
    await choose('Add to group', 'Reviews');
    await lists(['Reviews']);

    (await row('Reviews')).click();
    await lists(['Reviews', 'One', 'Two']);
    await menuOf(await row('One'));
    await choose('Remove from group');
    await lists(['Reviews', 'Two', 'Today', 'One']);
  });

  it('are those of the archive once it is asked for, to read or to bring back', async () => {
    thread('Away', { archived: true });
    thread('Here', usedNow());
    const props = { onClose: vi.fn() };
    await openThreads(ThreadSidebar, props);
    button('Archived threads').click();
    await lists(['Away']);
    const offered = await menuOf(await row('Away'));
    expect(offered).toEqual(expect.arrayContaining(['Open chat', 'Bring back', 'Delete']));
    expect(offered, 'the tabs have no place for what is put away').not.toContain('Add to group');
    await choose('Bring back');
    await lists([]);
    expect(document.body.textContent).toContain('No archived threads');
    button('Archived threads').click();
    await lists(['Today', 'Older']);

    button('Hide the sidebar').click();
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it('are said to be none where there are none', async () => {
    await openThreads(ThreadSidebar);
    await settles(() => expect(document.body.textContent).toContain('No threads yet'));
  });
});

describe('the search beside the chat', () => {
  const box = () => byRole('searchbox', 'Search threads and messages') as HTMLInputElement;
  /** What was found, each with what is marked in it */
  const found = () =>
    Array.from(document.querySelectorAll('button'))
      .filter((element) => element.textContent?.trim())
      .map((element) => [element.textContent!.trim(), Array.from(element.querySelectorAll('mark'), (mark) => mark.textContent)] as const);

  it('finds threads and what was said in them, opens what is pressed, and gives the list back once it is empty', async () => {
    const notes = thread('Notes');
    const plan = thread('Deploy plan', usedNow());
    const said = chatCommands.addMessage({ threadId: notes, text: 'on Friday, after the deploy', sender: 'user' }).id;
    const onOpen = vi.fn();
    await openThreads(ThreadSidebar, { onOpen });
    await writeIn(box(), 'deploy');
    await settles(() =>
      expect(found()).toEqual([
        [expect.stringMatching(/^Deploy plan\s*THR-\d+ · Backlog$/), ['Deploy']],
        [expect.stringMatching(/^Notes.*on Friday, after the deploy$/s), ['deploy']],
      ]),
    );
    const press = (at: number) =>
      Array.from(document.querySelectorAll('button'))
        .filter((one) => one.textContent?.trim())
        [at].click();
    press(0);
    expect(onOpen).toHaveBeenLastCalledWith({ type: 'OPEN_THREAD_CHAT', threadId: plan });
    press(1);
    expect(onOpen).toHaveBeenLastCalledWith({ type: 'OPEN_MESSAGE', threadId: notes, messageId: said });

    await writeIn(box(), 'deployed nowhere');
    await settles(() => expect(document.body.textContent).toContain('Nothing matches “deployed nowhere”'));
    button('Clear search').click();
    await lists(['Today']);
  });

  it('says so where it can’t search', async () => {
    thread('Plan');
    await openThreads(ThreadSidebar);
    vi.spyOn(chatQueries, 'searchMessages').mockImplementation(() => {
      throw new Error('The index is being built');
    });
    await writeIn(box(), 'deploy');
    await settles(() => expect(document.querySelector('[role="alert"]')?.textContent).toContain('Couldn’t search'));
    takeSystemErrors();
  });
});
