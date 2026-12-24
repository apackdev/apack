// The threads that are open as tabs in a window: how a person arranges them, what the window keeps of that, and what
// becomes of a tab whose thread changes elsewhere. What the strip itself does is the kit's
// (`packages/apack-ui/tests/design/tab-strip.spec.ts`)
import { choose, drag, leaveNothing, menuOf, openThreads, stored, thread, writeIn } from '../../../_support/threads-window.ts';
import { settles, takeSystemErrors } from '@apackdev/sdk/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import InlineTabBar from '#features/threads/fe/chat/inline-tab-bar.vue';
import ThreadTabs from '#features/threads/fe/components/ThreadTabs.vue';
import { threadCommands } from '#features/threads/be/repository/index.ts';
import { button, focused, input, press, unmountAll } from '../../../_support/page.ts';

afterEach(leaveNothing);

const nameOf = (element: Element) => element.querySelector('.truncate')?.textContent?.trim();

/** The tabs of each row, by name, the pinned row first: a group with its own in brackets */
const rows = () =>
  Array.from(document.querySelectorAll('[data-strip-row]'), (row) =>
    Array.from(row.querySelectorAll('[data-group], [role="tab"]'), (element) =>
      element.matches('[data-group]') ? `(${nameOf(element)})` : nameOf(element),
    ).join(' '),
  );
const tab = (name: string) =>
  settles(() => {
    const found = Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]')).filter((element) => nameOf(element) === name);
    if (found.length !== 1) throw new Error(`${found.length} tabs named "${name}", of ${JSON.stringify(rows())}`);
    return found[0];
  });
const label = (group: string) => document.querySelector<HTMLElement>(`[data-group] [aria-label^="${group}, "]`)!.parentElement!;
const active = () => nameOf(document.querySelector('[role="tab"][aria-selected="true"]')!);
const shows = (expected: string[]) => settles(() => expect(rows()).toEqual(expected));

/** Makes a group of a tab, and names it */
async function group(name: string, of: string) {
  await menuOf(await tab(of));
  await choose('Add to group', 'New group');
  await writeIn(input('Group name'), name);
  await press('Enter');
}

/** Opens the chat of each of these, which makes it a tab */
async function openEach(send: Awaited<ReturnType<typeof openThreads>>['send'], ...ids: string[]) {
  for (const threadId of ids) send({ type: 'OPEN_THREAD_CHAT', threadId });
}

describe('the tabs of a window', () => {
  it('are the threads that are pinned, and those that were opened in it, each brought up by a press on it', async () => {
    thread('Kept', { pinned: true });
    const other = thread('Other');
    thread('Put away', { pinned: true, archived: true });
    thread('Used last');
    const { send } = await openThreads(ThreadTabs);
    await shows(['Kept', 'Used last']);
    expect(active()).toBe('Used last');

    await openEach(send, other);
    await shows(['Kept', 'Used last Other']);
    expect(active()).toBe('Other');
    (await tab('Kept')).click();
    await settles(() => expect(active()).toBe('Kept'));
  });

  it('stand as they were left when the window opens again, in their groups too', async () => {
    const [one, two, three] = [thread('One'), thread('Two'), thread('Three')];
    const first = await openThreads(ThreadTabs);
    await openEach(first.send, one, two, three);
    await shows(['Three One Two']);
    await group('Reviews', 'One');
    expect(document.querySelector('[role="menu"]'), 'its menu, which it is named in, is gone').toBeNull();
    await drag(await tab('Three'), await tab('Two'));
    await shows(['(Reviews) One Two Three']);
    (await tab('Two')).click();
    await settles(() => expect(active()).toBe('Two'));
    await first.close();

    await openThreads(ThreadTabs);
    await shows(['(Reviews) One Two Three']);
    expect(active()).toBe('Two');
  });

  it('keep their names in step with their threads, and rename them where they are', async () => {
    const id = thread('Relase');
    await openThreads(ThreadTabs);
    (await tab('Relase')).focus();
    await press('F2');
    await writeIn(input('Tab name'), 'Release');
    await press('Enter');
    await shows(['Release']);
    expect(stored(id).topic).toBe('Release');
    expect(focused()).toBe('Release');

    threadCommands.update(id, { topic: 'Renamed by a flow' });
    await shows(['Renamed by a flow']);
  });

  it('offer what can be done with their thread', async () => {
    thread('One');
    await openThreads(ThreadTabs);
    const own = ['Rename', 'Pin', 'Add to group'];
    const ofThread = ['Open details', 'Open artifacts', 'Status', 'Copy short code', 'Archive', 'Delete'];
    expect(await menuOf(await tab('One'))).toEqual([...own, ...ofThread, 'Close', 'Close others']);
    const withKeys = [...document.querySelectorAll('[role="menuitem"][aria-keyshortcuts]')];
    expect(withKeys.map((row) => row.getAttribute('aria-keyshortcuts'))).toEqual(['Control+W']);
  });
});

describe('a tab', () => {
  it('goes with its thread, deleted or put away, and the one after it comes up', async () => {
    const [one, two, three] = [thread('One'), thread('Two'), thread('Three')];
    const { send } = await openThreads(ThreadTabs);
    await openEach(send, one, two);
    await shows(['Three One Two']);
    await openEach(send, three);
    threadCommands.delete(three);
    await shows(['One Two']);
    expect(active()).toBe('One');

    threadCommands.update(one, { archived: true });
    await shows(['Two']);
    expect(active()).toBe('Two');
  });

  it('is there for a thread of the archive that is opened, for as long as it is open', async () => {
    const old = thread('Old', { archived: true });
    thread('New');
    const { send } = await openThreads(ThreadTabs);
    await openEach(send, old);
    await shows(['New Old']);
    expect(active()).toBe('Old');
  });

  it('is closed by a key, but not while it is pinned, and says why', async () => {
    const [one] = [thread('One', { pinned: true }), thread('Two'), thread('Three')];
    const { send, prompts } = await openThreads(ThreadTabs);
    await openEach(send, one);
    (await tab('Three')).focus();
    await press('Delete');
    await shows(['One']);
    (await tab('One')).focus();
    await press('Delete');
    expect(prompts.notices).toMatchObject([{ kind: 'info', title: '“One” is pinned', text: 'Unpin it to close it.' }]);
    expect(rows()).toEqual(['One']);
  });

  it.each([
    ['the main window, and has used them', true, ['Two']],
    ['a popout, which draws no chat and closes by those keys', false, ['Two One']],
  ])('that is up is closed by its own keys in %s', async (_window, isMain, left) => {
    const [one] = [thread('One'), thread('Two')];
    const { send } = await openThreads(ThreadTabs, {}, {}, isMain);
    await openEach(send, one);
    await shows(['Two One']);
    expect(await press('w', { ctrlKey: true })).toBe(isMain);
    await shows(left);
  });

  it('after another is closed for as long as those keys are held', async () => {
    const [one, two] = [thread('One'), thread('Two'), thread('Three')];
    const { send } = await openThreads(ThreadTabs);
    await openEach(send, one, two);
    await shows(['Three One Two']);
    await press('w', { ctrlKey: true });
    await press('w', { ctrlKey: true, repeat: true });
    await shows(['Three']);
  });
});

describe('pinning', () => {
  it('is the thread’s, whichever window it is done in', async () => {
    const [one, two] = [thread('One'), thread('Two')];
    const { send } = await openThreads(ThreadTabs);
    await openEach(send, one);
    await menuOf(await tab('One'));
    await choose('Pin');
    await shows(['One', 'Two']);
    await settles(() => expect(stored(one).pinned).toBe(true));

    threadCommands.update(two, { pinned: true });
    await shows(['Two One']);
    threadCommands.update(one, { pinned: false });
    await shows(['Two', 'One']);
  });

  it('happens to a tab that is put beside another in the pinned row, and ends out of it', async () => {
    const [one] = [thread('One', { pinned: true }), thread('Two')];
    const two = thread('Three');
    await openThreads(ThreadTabs);
    await shows(['One', 'Three']);
    await drag(await tab('Three'), await tab('One'));
    await settles(() => expect(stored(two).pinned).toBe(true));
    await shows(['One Three']);
    expect(stored(one).pinned).toBe(true);
  });

  it('a group lasts, through whatever is read of its threads afterwards', async () => {
    const [one, two, three] = [thread('One'), thread('Two'), thread('Three')];
    const { send } = await openThreads(ThreadTabs);
    await openEach(send, one, two);
    await group('Reviews', 'One');
    await menuOf(await tab('Two'));
    await choose('Add to group', 'Reviews');
    await shows(['Three (Reviews) One Two']);

    await menuOf(label('Reviews'));
    await choose('Pin group');
    await shows(['(Reviews) One Two', 'Three']);
    await settles(() => expect([stored(one).pinned, stored(two).pinned]).toEqual([true, true]));
    threadCommands.update(one, { topic: 'One, renamed' });
    await shows(['(Reviews) One, renamed Two', 'Three']);

    await menuOf(await tab('Three'));
    await choose('Add to group', 'Reviews');
    await shows(['(Reviews) One, renamed Two Three']);
    await settles(() => expect(stored(three).pinned, 'one that is put in it is pinned with it').toBe(true));
    threadCommands.update(two, { topic: 'Two, renamed' });
    await shows(['(Reviews) One, renamed Two, renamed Three']);

    threadCommands.update(one, { pinned: false });
    await shows(['(Reviews) Two, renamed Three', 'One, renamed']);
  });

  it('stays as it was where it can’t be changed, and the person is told', async () => {
    thread('One');
    const { prompts } = await openThreads(ThreadTabs);
    vi.spyOn(threadCommands, 'update').mockImplementation(() => {
      throw new Error('The disk is full');
    });
    await menuOf(await tab('One'));
    await choose('Pin');
    await settles(() => expect(prompts.notices).toMatchObject([{ kind: 'error', title: "Couldn't pin “One”" }]));
    await shows(['One']);
    expect(document.querySelector('[role="tab"]')!.getAttribute('aria-label')).toBe('One');
    takeSystemErrors();
  });
});

it('stand over the chat only while they are asked for there, with a button that hides them', async () => {
  thread('One');
  const props = { visible: true, onClose: vi.fn() };
  await openThreads(InlineTabBar, props);
  await tab('One');
  button('Hide tabs').click();
  expect(props.onClose).toHaveBeenCalledOnce();
  unmountAll();
});
