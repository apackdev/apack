// The bar under the chat: the threads used last, the one that is open, and where a new one is made
import {
  choose,
  closeMenu,
  leaveNothing,
  menuOf,
  names,
  offered,
  openThreads,
  row,
  stored,
  thread,
  writeIn,
} from '../../../_support/threads-window.ts';
import { settles } from '@apackdev/sdk/testing';
import { afterEach, describe, expect, it } from 'vitest';
import RecentThreads from '#features/threads/fe/chat/recent-threads.vue';
import { featureSettings } from '#generated/settings.ts';
import { button, focused, input, press } from '../../../_support/page.ts';

afterEach(leaveNothing);

/** The bar, with what it asked of the chat it stands under */
async function openBar(props: Record<string, unknown> = {}) {
  const asked: unknown[][] = [];
  const heard = [
    'open-thread-chat',
    'view-dashboard',
    'toggle-inline-dashboard',
    'toggle-thread-sidebar',
    'toggle-inline-tabs',
    'new-thread',
    'new-thread-as-child',
    'new-thread-in-project',
    'new-thread-no-project',
  ];
  const listeners = Object.fromEntries(
    heard.map((name) => [
      `on${name.replace(/(^|-)(\w)/g, (_whole, _dash, letter: string) => letter.toUpperCase())}`,
      (...given: unknown[]) => asked.push([name, ...given]),
    ]),
  );
  const window = await openThreads(RecentThreads, { hasSidebar: false, hasArtifacts: false, hasTabs: false, ...listeners, ...props });
  return { ...window, asked };
}

const recent = () => Array.from(document.querySelectorAll('button')).find((one) => one.textContent?.trim().startsWith('Recent'))!;
const title = (name: string) => settles(() => button(`${name}: show its artifacts`));
const lists = (expected: string[]) => settles(() => expect(names()).toEqual(expected));

describe('the threads used last', () => {
  it('are as many as the settings say, in the order they say, without those that are put away', async () => {
    thread('Made first', { lastVisitedTimestamp: 90 });
    thread('Away', { archived: true, lastVisitedTimestamp: 99 });
    thread('Made next', { lastVisitedTimestamp: 60 });
    thread('Made last', { lastVisitedTimestamp: 70 });
    featureSettings.forFeature('threads').set({ path: ['recentThreadsLimit'], value: 2 });
    featureSettings.forFeature('threads').set({ path: ['recentThreadsSortOrder'], value: 'created' });
    await openBar();
    recent().click();
    await lists(['Made last', 'Made next']);
    featureSettings.forFeature('threads').set({ path: ['recentThreadsLimit'], value: 3 });
    await lists(['Made last', 'Made next', 'Made first']);
  });

  it('open from the keyboard, are gone along with the arrows, and give the focus back', async () => {
    const [one] = [thread('One'), thread('Two')];
    const { asked } = await openBar();
    await title('Two');
    const text = document.body.appendChild(document.createElement('button'));
    text.focus();
    await press(' ', { ctrlKey: true });
    await lists(['Two', 'One']);
    expect(recent().getAttribute('aria-expanded')).toBe('true');
    await settles(() => expect(focused()).toBe('Recent threads'));
    await press('ArrowDown');
    await press('Enter');
    await settles(() => expect(asked).toEqual([['open-thread-chat', one]]));
    expect(document.activeElement).toBe(text);
    expect(names()).toEqual([]);

    await press(' ', { ctrlKey: true });
    await lists(['Two', 'One']);
    await press('Escape');
    await lists([]);
    expect(document.activeElement).toBe(text);
  });

  it('stay shut while something is written elsewhere than to an agent, whose key that is', async () => {
    thread('One');
    await openBar();
    const field = document.body.appendChild(document.createElement('textarea'));
    field.focus();
    expect(await press(' ', { ctrlKey: true }), 'the key is left to it').toBe(false);
    expect(names()).toEqual([]);
  });

  it('have the menu every thread has', async () => {
    const id = thread('One');
    await openBar();
    recent().click();
    expect(await menuOf(await row('One'))).toEqual([
      'Open chat',
      'Details',
      'Artifacts',
      'Rename',
      'Status',
      'Copy short code',
      'Pin',
      'Archive',
      'Delete',
    ]);
    await choose('Pin');
    await settles(() => expect(stored(id).pinned).toBe(true));
  });
});

describe('the name of the open thread', () => {
  it('shows what was made in it, or with Cmd its tabs, and is renamed with F2', async () => {
    const id = thread('Relase');
    const { asked } = await openBar();
    const name = await title('Relase');
    name.click();
    name.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
    expect(asked).toEqual([['view-dashboard'], ['toggle-inline-tabs']]);
    expect(names(), 'neither opens the list the bar opens').toEqual([]);

    name.focus();
    await press('F2');
    await writeIn(input('Thread name'), 'Release');
    await press('Enter');
    await title('Release');
    expect(stored(id).topic).toBe('Release');
    expect(focused()).toBe('Release: show its artifacts');
  });

  it('has the menu of its thread, with what stands beside the chat and over it', async () => {
    thread('One');
    const { asked } = await openBar({ hasTabs: true });
    const all = await menuOf(await title('One'));
    expect(all.slice(0, 5)).toEqual(['Details', 'Artifacts', 'Rename', 'Status', 'Copy short code']);
    const isOn = (label: string) =>
      Array.from(document.querySelectorAll('[role="menuitemcheckbox"]'))
        .find((item) => item.textContent?.includes(label))
        ?.getAttribute('aria-checked');
    expect([isOn('Artifacts beside the chat'), isOn('Tabs over the chat')]).toEqual(['false', 'true']);
    await choose('Artifacts beside the chat');
    await menuOf(await title('One'));
    await choose('Tabs over the chat');
    expect(asked).toEqual([['toggle-inline-dashboard'], ['toggle-inline-tabs']]);
  });

  it('stands beside the button of the sidebar, which says whether that is shown', async () => {
    thread('One');
    const { asked } = await openBar({ hasSidebar: true });
    await title('One');
    const sidebar = button('Threads beside the chat');
    expect(sidebar.getAttribute('aria-pressed')).toBe('true');
    sidebar.click();
    sidebar.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(asked).toEqual([['toggle-thread-sidebar'], ['toggle-inline-dashboard']]);
  });
});

describe('a new thread', () => {
  const add = () => Array.from(document.querySelectorAll('button')).find((one) => one.textContent?.trim().startsWith('New'))!;

  it('is begun with a press, or as a child of one of the last, or in no project', async () => {
    const id = thread('One');
    const { asked } = await openBar();
    add().click();
    expect(await menuOf(add())).toEqual(['In project', 'As child of']);
    await choose('As child of', `${stored(id).shortCode} One`);
    await menuOf(add());
    await choose('In project', 'No project (ask me)');
    expect(asked).toEqual([['new-thread'], ['new-thread-as-child', id], ['new-thread-no-project']]);
  });

  it('says where projects are set up while there are none', async () => {
    await openBar();
    button('In a project, or under another thread').click();
    await settles(() => expect(offered()).toEqual(['In project', 'As child of']));
    await choose('In project');
    expect(offered()).toContain('Set up projects');
    await closeMenu();
  });
});
