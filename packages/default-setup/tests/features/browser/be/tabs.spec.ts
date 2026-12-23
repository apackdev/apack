// The browser's tabs are rows: each window's own, written as they change, and sent to the window that shows them
import { expect, it } from 'vitest';
import { startBrowser } from '../../../_support/browser.ts';

it('opens a tab beside the one it came from and in its group, and any other after them all', async () => {
  const { run, strip } = await startBrowser();
  const news = await run('open', { window: 'main', url: 'news' });
  await run('open', { window: 'main', url: 'mail' });
  await run('group', { tab: news, name: 'Reading', color: 'blue' });

  await run('open', { window: 'main', url: 'story', beside: news });
  await run('open', { window: 'main' });

  expect(await strip()).toEqual(['news in Reading', 'story in Reading', 'mail', '']);
});

it('keeps the tabs of the main window and those of the browser’s own window apart', async () => {
  const { run, strip, follow } = await startBrowser();
  const here = await run('open', { window: 'main', url: 'here' });
  const main = follow('tabs', { window: 'main' });
  await main.next();

  await run('open', { window: 'popout', url: 'there' });
  // A tab of the other window is not beside anything here
  await run('open', { window: 'popout', url: 'beside', beside: here });

  expect(await strip('popout')).toEqual(['there', 'beside']);
  expect(await strip('main')).toEqual(['here']);
  expect(main.updates, 'what the other window does is not sent here').toHaveLength(1);
});

it('takes a group away with the last of its tabs, however that leaves', async () => {
  const { run, read } = await startBrowser();
  const groups = async () => (await read('tabs', { window: 'main' })).groups.map((group) => group.name);
  const [a, b, c] = [
    await run('open', { window: 'main', url: 'a' }),
    await run('open', { window: 'main', url: 'b' }),
    await run('open', { window: 'main', url: 'c' }),
  ];
  await run('group', { tab: a, name: 'One', color: 'blue' });
  await run('group', { tab: b, name: 'Two', color: 'red' });
  await run('group', { tab: c, name: 'Three', color: 'green' });

  await run('close', { ids: [a] });
  expect(await groups()).toEqual(['Two', 'Three']);
  await run('arrange', { window: 'main', tabs: [{ id: c }, { id: b, group: await groupOf(b) }] });
  expect(await groups()).toEqual(['Two']);
  // Into a group of its own: the one it was in is left empty
  await run('group', { tab: b, name: 'Four', color: 'pink' });
  expect(await groups()).toEqual(['Four']);

  async function groupOf(id: typeof b) {
    return (await read('tabs', { window: 'main' })).tabs.find((tab) => tab.id === id)?.group;
  }
});

it('puts tabs in a new order, and a tab opened meanwhile after them', async () => {
  const { run, strip, read } = await startBrowser();
  const [a, b, c] = [
    await run('open', { window: 'main', url: 'a' }),
    await run('open', { window: 'main', url: 'b' }),
    await run('open', { window: 'main', url: 'c' }),
  ];
  await run('group', { tab: c, name: 'Work', color: 'blue' });
  const [{ id: work }] = (await read('tabs', { window: 'main' })).groups;
  await run('open', { window: 'main', url: 'meanwhile', beside: a });

  await run('arrange', { window: 'main', tabs: [{ id: c, group: work }, { id: a, group: work }, { id: b }] });

  expect(await strip()).toEqual(['c in Work', 'a in Work', 'b', 'meanwhile']);

  await run('close', { ids: [c, a] });
  await run('arrange', {
    window: 'main',
    tabs: [
      { id: a, group: work },
      { id: b, group: work },
    ],
  });
  expect(await strip(), 'a tab and a group that are gone stay gone').toEqual(['b', 'meanwhile']);
});

it('changes a group, and takes it away without its tabs', async () => {
  const { run, strip, read } = await startBrowser();
  const a = await run('open', { window: 'main', url: 'a' });
  const b = await run('open', { window: 'main', url: 'b', beside: a });
  await run('group', { tab: a, name: 'Group 1', color: 'blue' });
  const [group] = (await read('tabs', { window: 'main' })).groups;
  await run('arrange', {
    window: 'main',
    tabs: [
      { id: a, group: group.id },
      { id: b, group: group.id },
    ],
  });

  await run('changeGroup', { id: group.id, changes: { name: 'Work' } });
  await run('changeGroup', { id: group.id, changes: { color: 'teal', isCollapsed: true } });
  expect((await read('tabs', { window: 'main' })).groups).toEqual([{ id: group.id, name: 'Work', color: 'teal', isCollapsed: true }]);

  await run('ungroup', { id: group.id });
  expect(await strip()).toEqual(['a', 'b']);
  expect((await read('tabs', { window: 'main' })).groups).toEqual([]);
});

it('has a tab say what its page does, until it is closed', async () => {
  const { run, read } = await startBrowser();
  const id = await run('open', { window: 'main' });

  await run('page', { id, url: 'https://example.com/', title: '', icon: '', visit: 'typed' });
  await run('page', { id, title: 'Example' });
  await run('page', { id, icon: 'https://example.com/icon.png' });
  await run('mute', { id, isMuted: true });
  expect((await read('tabs', { window: 'main' })).tabs).toEqual([
    { id, url: 'https://example.com/', title: 'Example', icon: 'https://example.com/icon.png', isMuted: true },
  ]);

  await run('close', { ids: [id] });
  // The page still said something on its way out
  await run('page', { id, title: 'Goodbye' });
  await run('mute', { id, isMuted: false });
  expect((await read('tabs', { window: 'main' })).tabs).toEqual([]);
});

it('keeps an address as a bookmark once, in the order they were made', async () => {
  const { run, read } = await startBrowser();
  const bookmark = (url: string) => run('bookmark', { url, title: url.toUpperCase(), icon: '' });
  for (const url of ['b', 'a', 'b']) await bookmark(url);
  const titles = async () => (await read('bookmarks')).map(({ title }) => title);
  expect(await titles()).toEqual(['B', 'A']);

  await run('removeBookmark', { url: 'b' });
  expect(await titles()).toEqual(['A']);
});
