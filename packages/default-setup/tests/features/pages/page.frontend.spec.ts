// The page of Pages in a window, used as a person uses it, over the commands and the views as the app runs them.
import '../../setup.ts';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { settles } from '@apackdev/sdk/testing';
import { byRole, mount, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import { formatDateTime } from '@apackdev/ui/format';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { effectScope, nextTick } from 'vue';
import { get, query } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import { followPacks } from '#features/pages/pack-pages.ts';
import type { PageId } from '#features/pages/entities.ts';
import useReferences from '#features/pages/fe/references.ts';
import { saveTexts } from '#features/pages/fe/saved-text.ts';
import Transfers from '#features/pages/fe/Transfers.vue';
import { palette } from '#features/pages/offers.ts';
import { filesIn, folderOf } from '../../_support/folders.ts';
import { answered } from '../../_support/asks.ts';
import { drawn } from '../../_support/pages.ts';
import { buttonOf, canvas, factsOf, names, openWindow, rowOf, shown, textField, titleField, type } from '../../_support/pages-window.ts';
import { choose, click, drag, dropFiles, openMenu } from '../../_support/pointer.ts';
import { openPopover } from '../../_support/popover.ts';

/** The folder of the pages of each pack that runs */
const shipping = new Map<string, string | undefined>();
vi.mock(import('@apackdev/sdk/framework'), async (original) => ({ ...(await original()), getShippedDocuments: () => shipping }));

/** Why a view can't answer, by its name, for as long as it can't */
const broken = vi.hoisted(() => new Map<string, string>());
vi.mock(import('#features/pages/views.ts'), async (original) => {
  const module = await original();
  const { byId, search } = module.views;
  const breakable =
    <Args extends unknown[], Answer>(name: string, read: (...args: Args) => Answer) =>
    (...args: Args): Answer => {
      if (broken.has(name)) throw new Error(broken.get(name));
      return read(...args);
    };
  return { ...module, views: { ...module.views, byId: breakable('byId', byId), search: breakable('search', search) } };
});

afterEach(async () => {
  unmountAll();
  // What was typed last is still on its way, and its answer comes to a window
  await Promise.all(query.of('Document', { includeTrashed: true }).ids().map(saveTexts));
  vi.unstubAllGlobals();
  shipping.clear();
  broken.clear();
});

const stored = (id: PageId) => get(id);
/** What the keys go to, by its name */
const focused = () => document.activeElement?.getAttribute('aria-label');
const chosen = () =>
  [...document.querySelectorAll('[role="tree"][aria-label="Pages"] [aria-selected="true"]')].map((row) => row.textContent!.trim());
/** Adds a row to those that are chosen */
async function chooseAlso(name: string): Promise<void> {
  click(rowOf(name), { metaKey: true });
  await expect.poll(chosen).toContain(name);
}
/** What went wrong, as it is said */
const alerts = () => [...document.querySelectorAll('[role="alert"]')].map((alert) => alert.textContent!.replace(/\s+/g, ' ').trim());
/** Answers the question for a folder, once it is asked */
async function giveFolder(directory: string, action: string): Promise<HTMLInputElement> {
  const field = await settles(() => byRole('textbox', 'Folder') as HTMLInputElement);
  type(field, directory);
  await settle();
  click(byRole('button', action));
  return field;
}
/** A page that is gone to has the keys a frame after it is drawn */
async function twoFrames(): Promise<void> {
  for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame);
}
const isAsked = () => document.querySelector('[role="dialog"]') !== null;

describe('a page', () => {
  it('is made from the start, where its title is typed first and its text after it', async () => {
    const { crumbs } = await openWindow();
    expect(shown()).toContain('No pages yet');

    click(buttonOf('New page', canvas()));
    await expect.poll(focused).toBe('Title');
    expect(titleField().value).toBe('');
    await expect.poll(() => names()).toEqual(['Untitled']);
    type(titleField(), 'Plans');
    await expect.poll(() => names(), { message: 'once it is saved' }).toEqual(['Plans']);
    await expect.poll(crumbs).toEqual(['Pages', 'Plans']);

    await press('Enter');
    await expect.poll(focused).toBe('Page text');
    textField().editor!.commands.insertContent('First, a list');
    const [plans] = query.of('Document').ids();
    await expect.poll(() => stored(plans)!.content).toBe('First, a list');
    await expect.poll(shown).toContain('Saved');
  });

  it('takes the keys in its text when it is gone to, and is stored when it is left at once', async () => {
    const { run } = await openWindow();
    const plans = await answered(run.add({ page: { title: 'Plans' } }));
    await answered(run.add({ page: { title: 'Shopping' } }));
    await expect.poll(() => names()).toEqual(['Plans', 'Shopping']);

    click(rowOf('Plans'));
    await expect.poll(focused).toBe('Page text');
    textField().editor!.commands.insertContent('typed');
    click(rowOf('Shopping'));
    await expect.poll(() => stored(plans)!.content).toBe('typed');
    await expect.poll(() => titleField().value).toBe('Shopping');
    click(rowOf('Plans'));
    await expect.poll(() => textField().textContent).toBe('typed');
  });

  it('leaves the keys where the person began to type while it was read', async () => {
    const { run, send } = await openWindow();
    const plans = await answered(run.add({ page: { title: 'Plans' } }));
    send({ type: 'OPEN_ENTITY', id: plans });
    await nextTick();
    expect(document.querySelector('[aria-label="Page text"]'), 'it is still read').toBeNull();
    byRole('searchbox', 'Search pages').focus();
    await expect.poll(() => textField().editor).toBeDefined();
    await twoFrames();
    expect(focused()).toBe('Search pages');
  });

  it('leaves the keys in what is open over the window, which would close', async () => {
    const { run, send } = await openWindow();
    const plans = await answered(run.add({ page: { title: 'Plans' } }));
    const over = await openPopover();
    send({ type: 'OPEN_ENTITY', id: plans });
    await expect.poll(() => textField().editor).toBeDefined();
    await twoFrames();
    expect(over.hasKeys()).toBe(true);
  });

  it('stays under the hands of who writes in it while it can’t be read again, and gives way to another that can’t be', async () => {
    const { run } = await openWindow();
    const plans = await answered(run.add({ page: { title: 'Plans' } }));
    await answered(run.add({ page: { title: 'Shopping' } }));
    await expect.poll(() => names()).toEqual(['Plans', 'Shopping']);
    click(rowOf('Plans'));
    await expect.poll(focused).toBe('Page text');
    const field = textField();

    broken.set('byId', 'The page is broken');
    field.editor!.commands.insertContent('Low water');
    await expect.poll(alerts).toEqual([expect.stringContaining("Couldn't load the page again: The page is broken")]);
    field.editor!.commands.insertContent(' at six');
    await expect.poll(() => stored(plans)!.content).toBe('Low water at six');
    expect(textField(), 'with its cursor, and all that can be undone').toBe(field);
    expect(focused()).toBe('Page text');

    click(rowOf('Shopping'));
    await expect.poll(shown).toMatch(/Couldn't load the page ?The page is broken/);
    broken.clear();
    click(buttonOf('Try again'));
    await expect.poll(() => titleField().value).toBe('Shopping');
    expect(alerts()).toEqual([]);
  });

  it('is made in another by the button on its row, which is no part of what the row is called', async () => {
    const { run } = await openWindow();
    await answered(run.add({ page: { title: 'Plans' } }));
    await expect.poll(() => names()).toEqual(['Plans']);
    const button = byRole('button', 'New page in Plans');
    expect(button.getAttribute('aria-hidden')).toBe('true');
    click(button);
    await expect.poll(focused).toBe('Title');
    type(titleField(), 'Now');
    await expect.poll(() => names()).toEqual(['Plans', '  Now']);
  });

  it('has a title of one line, whatever is pasted into it', async () => {
    const { run, send } = await openWindow();
    const plans = await answered(run.add({ page: { title: 'Plans' } }));
    send({ type: 'OPEN_ENTITY', id: plans });
    await expect.poll(focused).toBe('Page text');
    type(titleField(), 'Plans\n  for the year');
    await expect.poll(() => stored(plans)!.title).toBe('Plans for the year');
    expect(titleField().value).toBe('Plans for the year');
  });

  it('is found in the tree wherever it was opened from, with what is above it in the header', async () => {
    const { crumbs, run, send } = await openWindow();
    const home = await answered(run.add({ page: { title: 'Home', icon: '🏡' } }));
    const plans = await answered(run.add({ page: { title: 'Plans' }, target: home, position: 'inside' }));
    const now = await answered(run.add({ page: { title: 'Now' }, target: plans, position: 'inside' }));
    await expect.poll(() => names()).toEqual(['🏡Home']);

    send({ type: 'OPEN_ENTITY', id: now });
    await expect.poll(crumbs).toEqual(['Pages', '🏡 Home', 'Plans', 'Now']);
    await expect.poll(() => names()).toEqual(['🏡Home', '  Plans', '    Now']);
    await expect.poll(chosen).toEqual(['Now']);
  });

  it('says when it was changed, which goes on by itself', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { run, send } = await openWindow();
    send({ type: 'OPEN_ENTITY', id: await answered(run.add({ page: { title: 'Plans' } })) });
    await expect.poll(shown).toContain('Edited just now');
    vi.advanceTimersByTime(5 * 60_000);
    await expect.poll(shown).toContain('Edited 5m ago');
  });

  it('lists the pages in it, and those that link to it', async () => {
    const { run, send } = await openWindow();
    const plans = await answered(run.add({ page: { title: 'Plans' } }));
    await answered(run.add({ page: { title: 'Now' }, target: plans, position: 'inside' }));
    await answered(run.add({ page: { title: 'Diary', content: `See [Plans](apack-ref://page/${plans})` } }));
    send({ type: 'OPEN_ENTITY', id: plans });
    await expect.poll(shown).toMatch(/Subpages Now.*Linked from Diary/);
  });

  it('is given a tag, and becomes a list of tasks from its menu', async () => {
    const { run, send } = await openWindow();
    const plans = await answered(run.add({ page: { title: 'Plans' } }));
    send({ type: 'OPEN_ENTITY', id: plans });
    await expect.poll(focused).toBe('Page text');
    click(byRole('button', 'Add tags'));
    await expect.poll(focused).toBe('Tags');
    type(document.activeElement as HTMLInputElement, 'garden');
    await settle();
    await press('Enter');
    await expect.poll(() => stored(plans)!.tags).toEqual(['garden']);

    await choose(byRole('button', 'Page actions'), 'Turn into', 'Task list');
    await expect.poll(shown).toContain('No tasks yet');
    click(buttonOf('New task', canvas()));
    await expect.poll(focused).toBe('Title');
    await expect.poll(() => names('Tasks in Plans')).toEqual(['Untitled']);
  });

  it('keeps what two windows typed in the same line until the person chose', async () => {
    const { run, send } = await openWindow();
    const plans = await answered(run.add({ page: { title: 'Plans', content: 'Paint it red' } }));
    send({ type: 'OPEN_ENTITY', id: plans });
    await expect.poll(focused).toBe('Page text');
    const { editor } = textField();
    editor!.commands.setContent('Paint it green');
    await answered(run.save({ id: plans, field: 'content', text: 'Paint it blue', base: 'Paint it red' }));

    await expect.poll(shown).toContain('The same lines changed while you were editing them.');
    expect([stored(plans)!.content, editor!.getText()]).toEqual(['Paint it blue', 'Paint it green']);
    expect(shown(), 'no save is on its way while it waits for the person').toContain('Not saved');
    click(byRole('button', 'Keep mine'));
    await expect.poll(() => stored(plans)!.content).toBe('Paint it green');
    await expect.poll(shown).not.toContain('The same lines');
    await expect.poll(shown).toContain('Saved');
  });
});

describe('the tree', () => {
  it('moves the page the keys are on, and gives it another name where it stands', async () => {
    const { run } = await openWindow();
    await answered(run.add({ page: { title: 'Plans' } }));
    await answered(run.add({ page: { title: 'Shopping' } }));
    await expect.poll(() => names()).toEqual(['Plans', 'Shopping']);
    byRole('tree', 'Pages').focus();
    click(rowOf('Shopping'));
    await expect.poll(focused).toBe('Page text');

    byRole('tree', 'Pages').focus();
    await press('ArrowUp', { altKey: true });
    await expect.poll(() => names()).toEqual(['Shopping', 'Plans']);
    await press('ArrowRight', { altKey: true });
    await expect.poll(() => names(), { message: 'the first one has none before it to be under' }).toEqual(['Shopping', 'Plans']);

    await press('F2');
    await settle();
    type(document.activeElement as HTMLInputElement, 'Groceries');
    await press('Enter');
    await expect.poll(() => names()).toEqual(['Groceries', 'Plans']);
    await expect.poll(() => titleField().value, { message: 'in the page that is open too' }).toBe('Groceries');
  });

  it('does to all that is chosen what the menu of one is asked for, and takes it along when one is dragged', async () => {
    const { prompts, run } = await openWindow();
    for (const title of ['Home', 'Plans', 'Shopping', 'Taxes']) await answered(run.add({ page: { title } }));
    await expect.poll(() => names()).toEqual(['Home', 'Plans', 'Shopping', 'Taxes']);
    await chooseAlso('Plans');
    await chooseAlso('Taxes');
    expect(chosen()).toEqual(['Plans', 'Taxes']);

    await choose(rowOf('Taxes'), 'Add to favorites');
    await expect
      .poll(() => query.of('Document').where('favorite', true).all(['title']))
      .toMatchObject([{ title: 'Plans' }, { title: 'Taxes' }]);
    await choose(rowOf('Plans'), 'Delete');
    await expect.poll(() => names()).toEqual(['Home', 'Shopping']);
    await expect.poll(() => prompts.notices).toMatchObject([{ title: 'Moved 2 pages to the trash' }]);
    prompts.notices[0].action!.run();
    await expect.poll(() => names()).toEqual(['Home', 'Plans', 'Shopping', 'Taxes']);
    drag(rowOf('Plans'), rowOf('Home'));
    await expect.poll(drawn).toBe('Home(Plans Taxes) Shopping');
  });

  it('makes pages of the files that are dropped beside it, and says which it leaves out', async () => {
    const { prompts } = await openWindow();
    const files = [new File(['# To do\n\nPaint'], 'Garden.md'), new File([''], 'garden.pdf')];
    const dataTransfer = { files, items: files.map(() => ({ kind: 'file', type: '' })), types: ['Files'] };
    const send = (type: string) =>
      canvas().dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer }));
    send('dragenter');
    await expect.poll(shown).toContain('Drop Markdown or text files');
    send('drop');
    await expect.poll(() => names()).toEqual(['Garden']);
    expect(shown()).not.toContain('Drop Markdown or text files');
    await expect.poll(() => titleField().value).toBe('Garden');
    expect(stored(query.of('Document').ids()[0])!.content).toBe('# To do\n\nPaint');
    await expect
      .poll(() => prompts.notices)
      .toMatchObject([{ title: 'Only Markdown and text files can become pages', text: 'Skipped 1 file.' }]);
  });

  it('makes pages of the files that are dropped in the tree, between two rows or in one of them', async () => {
    const { run } = await openWindow();
    for (const title of ['Home', 'Plans']) await answered(run.add({ page: { title } }));
    await expect.poll(() => names()).toEqual(['Home', 'Plans']);
    dropFiles([new File(['Milk'], 'Shopping.md'), new File([''], 'Taxes.txt')], rowOf('Plans'), 0.1);
    await expect.poll(drawn).toBe('Home Shopping Taxes Plans');
    await expect.poll(() => titleField().value, { message: 'the first of them is open' }).toBe('Shopping');
    await expect.poll(() => names()).toEqual(['Home', 'Shopping', 'Taxes', 'Plans']);
    dropFiles([new File([''], 'Garden.md')], rowOf('Home'), 0.5);
    await expect.poll(drawn).toBe('Home(Garden) Shopping Taxes Plans');
  });
});

describe('a page that is deleted', () => {
  it('goes to the trash with those under it, and is back where it was when that is undone', async () => {
    const { prompts, run, send } = await openWindow();
    const plans = await answered(run.add({ page: { title: 'Plans' } }));
    await answered(run.add({ page: { title: 'Now' }, target: plans, position: 'inside' }));
    await answered(run.add({ page: { title: 'Shopping' } }));
    send({ type: 'OPEN_ENTITY', id: plans });
    await expect.poll(focused).toBe('Page text');

    await choose(byRole('button', 'Page actions'), 'Delete');
    await expect.poll(() => names()).toEqual(['Shopping']);
    await expect.poll(shown).toContain('Moved to the trash just now');
    await expect.poll(() => prompts.notices).toMatchObject([{ title: 'Moved “Plans” to the trash', action: { label: 'Undo' } }]);
    expect(prompts.confirmations, 'nothing is lost yet, so nothing is asked').toEqual([]);

    prompts.notices[0].action!.run();
    await expect.poll(() => names()).toEqual(['Plans', 'Shopping']);
    expect(drawn()).toBe('Plans(Now) Shopping');
    await expect.poll(shown).not.toContain('Moved to the trash');
  });

  it('is gone for good once the person said so, who is asked about it by its name', async () => {
    let isSure = false;
    const { prompts, run, send } = await openWindow({ confirm: () => isSure });
    const plans = await answered(run.add({ page: { title: 'Plans' } }));
    await answered(run.add({ page: { title: 'Now' }, target: plans, position: 'inside' }));
    const untitled = await answered(run.add({}));
    await answered(run.trash({ ids: [plans] }));
    await answered(run.trash({ ids: [untitled] }));

    send({ type: 'PAGE.GO', name: 'trash', params: {} });
    await expect.poll(shown).toMatch(/Untitled.*Plans and 1 subpage/);
    click(byRole('button', 'Delete Plans permanently…'));
    await settle();
    expect(stored(plans), 'the person backed out').toBeDefined();
    isSure = true;
    click(byRole('button', 'Delete Plans permanently…'));
    await expect.poll(shown).not.toContain('Plans');
    click(byRole('button', 'Empty trash…'));
    await expect.poll(shown).toContain('Trash is empty');

    expect([stored(plans), stored(untitled)]).toEqual([null, null]);
    const asked = { title: 'Permanently delete “Plans”?', text: "This also deletes 1 subpage and can't be undone." };
    expect(prompts.confirmations).toMatchObject([asked, asked, { title: 'Permanently delete 1 page?' }]);
  });

  it('is said to be in the trash, where that can be undone, for no longer than it is there', async () => {
    const { prompts, run, send } = await openWindow({ confirm: true });
    for (const title of ['Home', 'Plans', 'Shopping']) await answered(run.add({ page: { title } }));
    for (const title of ['Home', 'Plans', 'Shopping']) {
      await expect.poll(() => names()).toContain(title);
      await choose(rowOf(title), 'Delete');
    }
    const told = () => prompts.notices.map(({ title }) => title);
    await expect.poll(told).toEqual(['Moved “Home” to the trash', 'Moved “Plans” to the trash', 'Moved “Shopping” to the trash']);

    send({ type: 'PAGE.GO', name: 'trash', params: {} });
    click(await settles(() => byRole('button', 'Restore Plans')));
    await expect.poll(told).toEqual(['Moved “Home” to the trash', 'Moved “Shopping” to the trash']);
    click(byRole('button', 'Delete Home permanently…'));
    await expect.poll(told).toEqual(['Moved “Shopping” to the trash']);
    click(byRole('button', 'Empty trash…'));
    await expect.poll(told).toEqual([]);
  });
});

describe('a page that a pack ships', () => {
  it('is what its pack ships again when that is asked for in its menu, which has it once the page was changed', async () => {
    const { prompts } = await openWindow({ confirm: true });
    shipping.set('setup', folderOf({ 'Tips.md': 'Some' }));
    await followPacks(new AbortController().signal);
    await expect.poll(() => names()).toEqual(['Tips']);
    click(rowOf('Tips'));
    await expect.poll(focused).toBe('Page text');
    const menu = byRole('button', 'Page actions');
    expect(await openMenu(menu)).not.toContain('Reset…');
    await press('Escape');

    textField().editor!.commands.setContent('Mine');
    const [tips] = query.of('Document').ids();
    await expect.poll(() => stored(tips)!.content).toBe('Mine');
    await choose(menu, 'Reset…');
    await expect.poll(() => textField().textContent).toBe('Some');
    expect([stored(tips)!.content, prompts.confirmations]).toEqual(['Some', [expect.objectContaining({ title: 'Reset “Tips”?' })]]);
  });
});

describe('a list of tasks', () => {
  async function openList() {
    const window = await openWindow();
    const { run, send } = window;
    const list = await answered(run.add({ page: { title: 'Today', type: 'tasklist' } }));
    const inList = { target: list, position: 'inside' } as const;
    const ship = await answered(run.add({ page: { title: 'Ship', completed: false }, ...inList }));
    await answered(run.add({ page: { title: 'Rest', completed: false }, ...inList }));
    send({ type: 'OPEN_ENTITY', id: list });
    await expect.poll(() => names('Tasks in Today')).toEqual(['Ship', 'Rest']);
    return { ...window, list, ship };
  }

  it('is beside the task that is open, whose text leaves the keys to it, unless that is opened by itself', async () => {
    await openList();
    const ship = rowOf('Ship', 'Tasks in Today');
    byRole('tree', 'Tasks in Today').focus();
    click(ship);
    await expect.poll(() => titleField().value).toBe('Ship');
    await expect.poll(() => textField().editor).toBeDefined();
    await twoFrames();
    expect([focused(), names('Tasks in Today')]).toEqual(['Tasks in Today', ['Ship', 'Rest']]);

    ship.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
    await expect.poll(() => document.querySelectorAll('[role="tree"]').length).toBe(1);
    await expect.poll(() => titleField().value).toBe('Ship');
  });

  it('has its tasks beside its own text, and not under it too', async () => {
    await openList();
    await expect.poll(() => titleField().value).toBe('Today');
    expect(shown().match(/Ship/g)).toHaveLength(1);
  });

  it('says how much is done, shows that apart, and hides it', async () => {
    const { ship } = await openList();
    click(byRole('checkbox', 'Ship is done'));
    await expect.poll(() => names('Tasks in Today')).toEqual(['Rest', 'Ship']);
    expect([stored(ship)!.completed, shown()]).toEqual([true, expect.stringContaining('1/2')]);
    click(rowOf('Today').querySelector('[data-tree-chevron]')!);
    await expect.poll(() => names()).toEqual(['Today', '  Rest', '  Ship']);
    const icon = (name: string) => rowOf(name).querySelector('svg')!.innerHTML;
    expect(icon('Ship'), 'its icon in the tree says that it is done').not.toBe(icon('Rest'));
    click(buttonOf('Hide 1 completed', canvas()));
    await expect.poll(() => names('Tasks in Today')).toEqual(['Rest']);
  });
});

describe('a folder on disk', () => {
  const FILES = 'Files in notes';
  /** Opens the page of a new folder that holds these, and shows `listed` */
  async function openFolder(
    files: Record<string, string>,
    listed: string[] = Object.keys(files),
    answers?: Parameters<typeof openWindow>[0],
  ) {
    const directory = path.join(
      folderOf(Object.fromEntries(Object.entries(files).map(([file, text]) => [`notes/${file}`, text]))),
      'notes',
    );
    const window = await openWindow(answers);
    const id = await answered(window.run.linkFolder({ directory }));
    window.send({ type: 'OPEN_ENTITY', id });
    await expect.poll(() => names(FILES)).toEqual(listed);
    return { ...window, directory, id };
  }

  it('shows its files, one of which is written in as a page is and goes on when it is renamed', async () => {
    const { crumbs, directory } = await openFolder({ 'plan.md': 'one', 'run.sh': 'ls' });
    click(rowOf('plan.md', FILES));
    await expect.poll(focused).toBe('File text');
    const field = textField('File text');
    field.editor!.commands.setContent('one two');
    await expect.poll(() => filesIn(directory)['plan.md']).toBe('one two');

    const name = byRole('textbox', 'File name') as HTMLInputElement;
    field.editor!.commands.setContent('one two three');
    type(name, 'plans.md');
    name.dispatchEvent(new Event('change', { bubbles: true }));
    await expect.poll(crumbs).toEqual(['Pages', 'notes', 'plans.md']);
    expect(filesIn(directory), 'what was typed before went with it').toEqual({ 'plans.md': 'one two three', 'run.sh': 'ls' });
    expect(textField('File text'), 'with its cursor and what can be undone').toBe(field);
    field.editor!.commands.setContent('four');
    await expect.poll(() => filesIn(directory)['plans.md']).toBe('four');
  });

  it('opens the folders in it where it is shown, while the tree has it closed', async () => {
    await openFolder({ 'plans/now.md': 'one', 'other.md': '' }, ['plans', 'other.md']);
    await expect.poll(() => names()).toEqual(['notes']);
    click(rowOf('plans', FILES));
    await expect.poll(() => names(FILES)).toEqual(['plans', '  now.md', 'other.md']);
    expect(names()).toEqual(['notes']);
  });

  it('tells the kind, the size and the time of each file, in the order that is asked for from then on', async () => {
    const { directory, send } = await openFolder({ 'art/a.md': '', 'b.csv': '1,2', 'c.md': 'one two' }, ['art', 'b.csv', 'c.md']);
    const changed = new Date(2024, 2, 12, 14, 5);
    for (const [name, days] of Object.entries({ 'art': 0, 'b.csv': 2, 'c.md': 1 })) {
      const then = new Date(changed);
      then.setDate(then.getDate() + days);
      fs.utimesSync(path.join(directory, name), then, then);
    }
    click(byRole('button', 'Refresh'));
    const factsNow = () => ['art', 'b.csv', 'c.md'].map((name) => factsOf(rowOf(name, FILES)));
    await expect.poll(factsNow).toEqual([
      ['Folder', '', formatDateTime(changed)],
      ['CSV', '3 B', expect.any(String)],
      ['Markdown', '7 B', expect.any(String)],
    ]);

    click(byRole('button', 'Size'));
    await expect.poll(() => names(FILES)).toEqual(['art', 'c.md', 'b.csv']);
    click(byRole('button', 'Modified'));
    await expect.poll(() => names(FILES)).toEqual(['art', 'b.csv', 'c.md']);
    click(byRole('button', 'Modified'));
    await expect.poll(() => names(FILES)).toEqual(['art', 'c.md', 'b.csv']);
    const button = byRole('button', 'Modified');
    expect([button.getAttribute('aria-pressed'), button.title]).toEqual(['true', 'Ascending']);

    send({ type: 'PAGE.GO', name: 'trash', params: {} });
    await expect.poll(shown).toContain('Trash is empty');
    click(rowOf('notes'));
    await expect.poll(() => (document.querySelector(`[aria-label="${FILES}"]`) ? names(FILES) : [])).toEqual(['art', 'c.md', 'b.csv']);
  });

  it('gives a file to the system’s trash, once the person said so', async () => {
    let isSure = false;
    let hasTrash = false;
    const { directory, prompts } = await openFolder({ 'other.md': '', 'plan.md': 'one' }, undefined, { confirm: () => isSure });
    const trashItem = vi.fn(async (file: string) => {
      if (hasTrash) fs.rmSync(file);
      return hasTrash;
    });
    vi.stubGlobal('electronAPI', { shell: { trashItem } });
    click(rowOf('plan.md', FILES));
    await expect.poll(focused).toBe('File text');
    const remove = () => choose(byRole('button', 'File actions'), 'Move to trash…');
    await remove();
    expect(trashItem).not.toHaveBeenCalled();
    expect(prompts.confirmations).toMatchObject([{ title: 'Move “plan.md” to the system trash?' }]);
    isSure = true;
    await remove();
    await expect.poll(() => prompts.notices).toMatchObject([{ kind: 'error', title: "Couldn't move “plan.md” to the trash" }]);
    hasTrash = true;
    await remove();
    await expect.poll(() => names(FILES)).toEqual(['other.md']);
    expect(trashItem.mock.calls).toEqual([[path.join(directory, 'plan.md')], [path.join(directory, 'plan.md')]]);
  });

  it('gives its files another folder, where the one that is open goes on, and several to the trash at once', async () => {
    const files = { 'plans/now.md': 'one', 'later.md': 'two', 'other.md': 'three' };
    const { crumbs, directory, prompts } = await openFolder(files, ['plans', 'later.md', 'other.md'], { confirm: true });
    vi.stubGlobal('electronAPI', { shell: { trashItem: async (file: string) => (fs.rmSync(file, { recursive: true }), true) } });
    click(rowOf('later.md', FILES));
    await expect.poll(focused).toBe('File text');
    textField('File text').editor!.commands.setContent('two three');
    await expect.poll(() => names()).toEqual(['notes', '  plans', '  later.md', '  other.md']);
    await chooseAlso('other.md');
    expect(chosen()).toEqual(['later.md', 'other.md']);

    drag(rowOf('other.md'), rowOf('plans'));
    await expect.poll(crumbs).toEqual(['Pages', 'notes', 'plans', 'later.md']);
    expect(filesIn(directory)).toEqual({ 'plans/later.md': 'two three', 'plans/now.md': 'one', 'plans/other.md': 'three' });

    await expect.poll(() => names()).toEqual(['notes', '  plans', '    later.md', '    now.md', '    other.md']);
    await chooseAlso('now.md');
    await chooseAlso('plans');
    await choose(rowOf('now.md'), 'Move to trash…');
    expect(prompts.confirmations, 'the folder takes along what is in it').toMatchObject([{ title: 'Move “plans” to the system trash?' }]);
    await expect.poll(() => names(FILES)).toEqual([]);
    expect(prompts.notices).toEqual([]);
  });

  it('says so when it is gone, and shows another that is chosen for it', async () => {
    const { directory, run, id } = await openFolder({ 'plan.md': 'one' });
    fs.renameSync(directory, `${directory}-moved`);
    click(byRole('button', 'Refresh'));
    await expect.poll(shown).toContain("Couldn't open this folder");
    await answered(run.relinkFolder({ id, directory: `${directory}-moved` }));
    await expect.poll(() => names('Files in notes-moved')).toEqual(['plan.md']);
  });
});

describe('a text elsewhere', () => {
  it('can refer to a page, which it finds by its name and its code', async () => {
    const { run } = await openWindow();
    const id = await answered(run.add({ page: { title: 'Plans' } }));
    const scope = effectScope();
    const items = scope.run(useReferences)!;
    await expect.poll(() => items.value).toEqual([{ id, shortCode: stored(id)!.shortCode, label: 'Plans', type: 'page' }]);
    scope.stop();
  });
});

describe('a folder that is asked for', () => {
  const said = () => document.querySelector('[role="dialog"] [role="status"]')?.textContent;

  it('gives its Markdown files as pages, and is asked for again when nothing is there', async () => {
    const from = folderOf({ 'Plans.md': 'one', 'Plans/Now.md': 'two' });
    const { send } = await openWindow();
    send({ type: 'PAGE.RUN', name: 'import' });
    const field = await giveFolder(`${from}/nowhere`, 'Import');
    await expect.poll(() => field.getAttribute('aria-invalid')).toBe('true');
    await giveFolder(from, 'Import');
    await expect.poll(said).toContain('2 pages added');
    await expect.poll(() => document.activeElement!.textContent!.trim()).toBe('Done');
    await press('Enter');
    await expect.poll(isAsked).toBe(false);
    await expect.poll(() => names()).toEqual(['Plans']);
  });

  it('is said in a notice what became of when the page is left before', async () => {
    const into = folderOf();
    const { prompts, run, send } = await openWindow();
    await answered(run.add({ page: { title: 'Plans', content: 'one' } }));
    send({ type: 'PAGE.RUN', name: 'export' });
    await giveFolder(into, 'Export');
    unmountAll();
    await expect.poll(() => prompts.notices).toMatchObject([{ kind: 'success', title: 'Exported 1 page' }]);
    expect(path.dirname(prompts.notices[0].text!)).toBe(into);
  });

  it('gets a page and all under it as files, in a folder of their own', async () => {
    const into = folderOf();
    const { run } = await openWindow();
    const plans = await answered(run.add({ page: { title: 'Plans', content: 'one' } }));
    await answered(run.add({ page: { title: 'Now', content: 'two' }, target: plans, position: 'inside' }));
    await answered(run.add({ page: { title: 'Shopping' } }));
    await expect.poll(() => names()).toEqual(['Plans', 'Shopping']);
    await choose(rowOf('Plans'), 'Export…');
    await giveFolder(into, 'Export');
    await expect.poll(said).toContain('Exported 2 pages');
    const written = Object.keys(filesIn(into)).map((file) => file.split('/').slice(1).join('/'));
    expect(written).toEqual(['Plans/Now.md', 'Plans/index.md']);
    expect(fs.readdirSync(into)).toHaveLength(1);
  });

  it('is asked for in the settings too, where every page is written into it, and read from it', async () => {
    const into = folderOf();
    let chosen = into;
    vi.stubGlobal('electronAPI', { fileUtils: { selectPath: async () => chosen }, shell: {} });
    const { run } = await openWindow();
    await answered(run.add({ page: { title: 'Plans', content: 'one' } }));
    const settings = await mount(Transfers);
    click(byRole('button', 'Export all pages…'));
    await expect.poll(() => settings.textContent).toContain('Exported 1 page');
    chosen = path.join(into, fs.readdirSync(into)[0]!);
    click(byRole('button', 'Import pages…'));
    await expect.poll(() => settings.textContent).toContain('1 page unchanged');
    chosen = path.join(into, 'nowhere');
    click(byRole('button', 'Import pages…'));
    await expect.poll(() => settings.textContent).toContain('Import failed');
  });

  it('stands among the pages, once the person browsed for it', async () => {
    const directory = path.join(folderOf({ 'notes/plan.md': 'one' }), 'notes');
    vi.stubGlobal('electronAPI', { fileUtils: { selectDirectory: async () => directory }, shell: {} });
    const { crumbs, send } = await openWindow();
    send({ type: 'PAGE.RUN', name: 'link-folder' });
    click(await settles(() => byRole('button', 'Choose folder…')));
    await expect.poll(() => (byRole('textbox', 'Folder') as HTMLInputElement).value).toBe(directory);
    click(byRole('button', 'Add'));
    await expect.poll(crumbs).toEqual(['Pages', 'notes']);
    await expect.poll(() => names('Files in notes')).toEqual(['plan.md']);
    await expect.poll(isAsked).toBe(false);
  });
});

describe('the tags', () => {
  const tagsOf = (id: PageId) => stored(id)!.tags;

  it('are gone to from the menu over the pages, which the space beside them has too', async () => {
    await openWindow();
    const offered = await openMenu(byRole('button', 'More actions'));
    await press('Escape');
    await settle();
    expect(await openMenu(byRole('tree', 'Pages'))).toEqual(offered);
    await press('Escape');
    await settle();
    await choose(byRole('tree', 'Pages'), 'Manage tags…');
    expect(byRole('dialog', 'Tags').contains(byRole('textbox', 'New tag'))).toBe(true);
  });

  it('show the pages that have one, and are changed on all of them in a list of their own', async () => {
    const { prompts, run } = await openWindow({ confirm: true });
    const plans = await answered(run.add({ page: { title: 'Plans', tags: ['garden', 'home'] } }));
    const shopping = await answered(run.add({ page: { title: 'Shopping', tags: ['shop'] } }));
    await answered(run.add({ page: { title: 'Taxes' } }));
    await expect.poll(() => names()).toEqual(['Plans', 'Shopping', 'Taxes']);

    const listed = () => document.querySelector('nav')!.textContent;
    await expect.poll(listed).toContain('Tags');
    click(byRole('button', 'Tags'));
    await expect.poll(listed).toContain('garden');
    click(buttonOf('garden'));
    const found = () => [...document.querySelectorAll('nav [role="option"]')].map((option) => option.textContent!.trim());
    await expect.poll(found).toEqual(['Plans']);
    click(byRole('button', 'Remove the garden filter'));
    await expect.poll(() => names()).toEqual(['Plans', 'Shopping', 'Taxes']);

    click(byRole('button', 'Manage tags'));
    const field = await settles(() => byRole('textbox', 'Name of shop') as HTMLInputElement);
    type(field, 'garden');
    field.dispatchEvent(new Event('change', { bubbles: true }));
    await expect.poll(() => tagsOf(shopping)).toEqual(['garden']);
    click(byRole('button', 'Remove home…'));
    await expect.poll(() => tagsOf(plans)).toEqual(['garden']);
    expect(prompts.confirmations).toMatchObject([{ title: 'Merge “shop” into “garden”?' }, { title: 'Remove “home” from 1 page?' }]);

    type(byRole('textbox', 'New tag') as HTMLInputElement, 'later');
    await settle();
    click(byRole('button', 'Add'));
    await expect.poll(() => settingsOf('pages').get().tags.at(-1)).toEqual({ name: 'later' });
    await expect.poll(() => document.querySelector('[role="dialog"] [aria-label="Color of later: none"]')).not.toBeNull();
    click(byRole('button', 'Color of later: none'));
    await settle();
    click(document.querySelector('[role="group"][aria-label="Color of later"] button')!);
    await expect.poll(() => settingsOf('pages').get().tags.at(-1)).toEqual({ name: 'later', color: expect.stringMatching(/^#/) });
  });

  it('are said to be on no page once the one that had the tag looked for is in the trash', async () => {
    const { run } = await openWindow();
    const plans = await answered(run.add({ page: { title: 'Plans', tags: ['garden'] } }));
    click(await settles(() => byRole('button', 'Tags')));
    click(await settles(() => buttonOf('garden')));
    await answered(run.trash({ ids: [plans] }));
    await expect.poll(() => document.querySelector('nav')!.textContent).toContain('No page is tagged “garden”');
  });
});

describe('the search over the tree', () => {
  it('shows where the words are, and opens what the keys chose', async () => {
    const { run, send } = await openWindow();
    await answered(run.add({ page: { title: 'Garden plans', content: 'Plant the **tomatoes** early' } }));
    await answered(run.add({ page: { title: 'Shopping', content: 'milk, tomatoes' } }));
    await answered(run.add({ page: { title: 'Taxes' } }));
    send({ type: 'PAGE.RUN', name: 'search-pages' });
    await expect.poll(focused).toBe('Search pages');
    type(document.activeElement as HTMLInputElement, 'tomato');
    const found = () => [...document.querySelectorAll('nav [role="option"]')].map((option) => option.textContent!.trim());
    await expect.poll(() => found().toSorted()).toEqual(['Garden plansPlant the tomatoes early', 'Shoppingmilk, tomatoes']);
    expect([...document.querySelectorAll('nav [role="option"] mark')].map((mark) => mark.textContent)).toEqual(['tomatoes', 'tomatoes']);

    const second = found()[1];
    await press('ArrowDown');
    await press('Enter');
    await expect.poll(() => second.startsWith(titleField().value)).toBe(true);
  });

  it('says so when it can’t be done', async () => {
    const { run, send } = await openWindow();
    await answered(run.add({ page: { title: 'Plans' } }));
    broken.set('search', 'The index is broken');
    send({ type: 'PAGE.RUN', name: 'search-pages' });
    await expect.poll(focused).toBe('Search pages');
    type(document.activeElement as HTMLInputElement, 'plans');
    await expect.poll(alerts).toContain("Couldn't search: The index is broken");
  });

  it('is what finds something at the start, as the text that is open is once there is one', async () => {
    const { run, send } = await openWindow();
    const plans = await answered(run.add({ page: { title: 'Plans', content: 'Paint' } }));
    await expect.poll(() => names()).toEqual(['Plans']);
    send({ type: 'PAGE.RUN', name: 'find' });
    await expect.poll(focused).toBe('Search pages');
    expect(canvas().contains(document.activeElement)).toBe(true);

    send({ type: 'OPEN_ENTITY', id: plans });
    await expect.poll(focused).toBe('Page text');
    send({ type: 'PAGE.RUN', name: 'find' });
    await expect.poll(focused).toBe('Find in text');

    send({ type: 'PAGE.GO', name: 'trash', params: {} });
    await expect.poll(shown).toContain('Trash is empty');
    send({ type: 'OPEN_ENTITY', id: plans });
    send({ type: 'PAGE.RUN', name: 'find' });
    await expect.poll(focused).toBe('Find in text');
    await twoFrames();
    expect(focused(), 'the text of the page that was gone to').toBe('Find in text');
  });
});

describe('what the palette lists of the page', () => {
  it('is done by it, all of it, while a page is open', async () => {
    const { run, send, waiting } = await openWindow();
    const plans = await answered(run.add({ page: { title: 'Plans' } }));
    for (const { event, title } of palette) {
      send({ type: 'OPEN_ENTITY', id: plans });
      send(event);
      await expect.poll(waiting, { message: title }).toBeUndefined();
    }
    await expect.poll(shown).toContain('Trash is empty');
  });
});
