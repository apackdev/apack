// The file tree used from the keyboard, over the explorer's own state
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { bindSettings } from '#generated/settings-fe.ts';
import { provide } from '#generated/state-fe.ts';
import codeState from '#features/code/fe/state.ts';
import ExplorerPanel from '#features/code/fe/features/explorer/ExplorerPanel.vue';
import { announced, mount, press, pressMenuKey, unmountAll } from '../../../../../_support/page.ts';
import { startMachine } from '../../_support/asks.ts';

const selected = () => [...document.querySelectorAll('[role="treeitem"][aria-selected="true"]')].map((item) => item.textContent);
const started = () => startMachine(codeState, { id: 'default-setup/code' });
let h: ReturnType<typeof started>;
let settings: ReturnType<typeof bindSettings>;
const tree = () => document.querySelector<HTMLElement>('[role="tree"]')!;
/** The item the tree says the keys are on, by the name it shows */
const current = () => document.getElementById(tree().getAttribute('aria-activedescendant') ?? '')?.textContent?.trim();

beforeEach(async () => {
  startFeTestRuntime();
  settings = bindSettings(fakeSettings());
  settings.activate();
  // What a browser has and jsdom does not
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  Element.prototype.scrollIntoView = () => {};
  h = started();
  h.send({ type: 'SURFACE_STARTED', ownsAppLayout: true });
  await h.latestAsk('GET_CODE_START').answer({ baseDirectory: '/work' });
  await h.latestAsk('explorer.LIST_FILES').answer({
    path: '/work',
    files: [
      { name: 'src', path: '/work/src', type: 'directory' },
      ...['a.ts', 'b.ts', 'c.ts'].map((name) => ({ name, path: `/work/${name}`, type: 'file' })),
    ],
  });
  await mount(ExplorerPanel, {}, (app) => provide(app, h.sys));
  tree().focus();
});
afterEach(() => {
  unmountAll();
  h.stop();
  settings.dispose();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
});

it('says which item the arrows are on, and opens a file with Space', async () => {
  await press('ArrowDown');
  expect(current()).toBe('src');
  await press('ArrowDown');
  expect(current()).toBe('a.ts');
  await press(' ');
  expect(h.asksOf('explorer.READ_FILE').map((ask) => ask.event.path)).toEqual(['/work/a.ts']);
});

it('clears the selection on Escape, and leaves Escape to the rest of the window when nothing is selected', async () => {
  await press('ArrowDown');
  expect(await press('Escape')).toBe(true);
  expect(document.querySelector('[role="treeitem"][aria-selected="true"]')).toBeNull();
  expect(await press('Escape')).toBe(false);
});

it('unfolds and folds a folder with Space', async () => {
  const unfolded = () =>
    document.getElementById(tree().getAttribute('aria-activedescendant')!)?.closest('[aria-expanded]')?.getAttribute('aria-expanded');
  await press('ArrowDown');
  await press(' ');
  await h.latestAsk('explorer.LIST_FILES').answer({ path: '/work/src', files: [] });
  await vi.waitFor(() => expect(unfolded()).toBe('true'));
  await press(' ');
  expect(unfolded()).toBe('false');
});

it('selects several with Shift and with Cmd, and moves them into a folder from its menu', async () => {
  await press('ArrowDown');
  await press('ArrowDown');
  await press('ArrowDown', { shiftKey: true });
  await press('ArrowDown', { shiftKey: true });
  expect([selected(), current(), announced()]).toEqual([['a.ts', 'b.ts', 'c.ts'], 'c.ts', '3 selected']);
  await press('ArrowUp', { shiftKey: true });
  expect(selected()).toEqual(['a.ts', 'b.ts']);

  await press('ArrowUp', { metaKey: true });
  await press('Enter', { metaKey: true });
  expect([selected(), current()], 'taken out, with the keys still on it').toEqual([['b.ts'], 'a.ts']);
  await press('Enter', { metaKey: true });
  await press('ArrowUp', { metaKey: true });
  expect([selected(), current()]).toEqual([['a.ts', 'b.ts'], 'src']);

  await pressMenuKey();
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
  const move = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent?.trim() === 'Move 2 Selected to src',
  )!;
  move.focus();
  await press('Enter');
  expect(h.latestAsk('explorer.MOVE_FILES').event).toMatchObject({ sourcePaths: ['/work/a.ts', '/work/b.ts'], targetDir: '/work/src' });
});

it('takes an item in or out once, however long Cmd and Enter are held', async () => {
  await press('ArrowDown');
  await press('ArrowDown', { metaKey: true });
  await press('Enter', { metaKey: true });
  await press('Enter', { metaKey: true, repeat: true });
  expect(selected()).toEqual(['src', 'a.ts']);
});

it('starts a range at what is selected, not at the item last taken out or a selection since cleared', async () => {
  for (const _ of ['src', 'a.ts', 'b.ts', 'c.ts']) await press('ArrowDown');
  await press('ArrowUp', { metaKey: true });
  await press('ArrowUp', { metaKey: true });
  await press('Enter', { metaKey: true });
  // c.ts and a.ts, and then c.ts alone
  await press('Enter', { metaKey: true });
  await press('ArrowDown', { shiftKey: true });
  expect(selected()).toEqual(['b.ts', 'c.ts']);
});

it('asks about deleting the item the keys are on, whatever else is selected', async () => {
  /** What the question names, which Escape then answers with no */
  const askedAbout = async () => {
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).not.toBeNull());
    const text = document.querySelector('[role="dialog"], [role="alertdialog"]')!.textContent!;
    await press('Escape');
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull());
    tree().focus();
    return ['a.ts', 'b.ts', 'c.ts'].filter((name) => text.includes(name));
  };
  await press('ArrowDown');
  await press('ArrowDown');
  await press('ArrowDown', { shiftKey: true });
  expect([selected(), current()]).toEqual([['a.ts', 'b.ts'], 'b.ts']);
  await press('Delete');
  expect(await askedAbout()).toEqual(['b.ts']);

  await press('ArrowDown', { metaKey: true });
  expect([selected(), current()]).toEqual([['a.ts', 'b.ts'], 'c.ts']);
  await press('Backspace');
  expect(await askedAbout()).toEqual(['c.ts']);
});

describe('deleting', () => {
  /** Opens files and types into the ones in `edited` */
  async function open(paths: string[], edited: string[]) {
    for (const path of paths) {
      h.sys.send(h.childHandle('explorer') as never, { type: 'explorer.OPEN_FILE', path } as never);
      await h.latestAsk('explorer.READ_FILE').answer({ path, content: 'saved', encoding: 'utf-8', size: 5 });
      h.send({ type: 'PROMOTE_PREVIEW_TAB', path });
    }
    for (const path of edited) h.send({ type: 'UPDATE_TAB_CONTENT', path, content: 'typed' });
  }
  const asked = async () => {
    await press('Delete');
    return (await vi.waitFor(() => document.querySelector<HTMLElement>('[role="alertdialog"]')!.textContent))!;
  };

  it('a folder names the files in it that are open with text nobody saved', async () => {
    await open(
      ['/work/src/a.ts', '/work/src/deep/a.ts', '/work/src/b.ts', '/work/srcs.ts'],
      ['/work/src/a.ts', '/work/src/deep/a.ts', '/work/srcs.ts'],
    );
    tree().focus();
    await press('ArrowDown');

    const question = await asked();

    expect(question).toContain("delete 'src'");
    expect(question).toContain('2 files are open with changes that are not saved, and they are lost with them: a.ts, deep/a.ts.');
  });

  it('says nothing of tabs when every one is saved', async () => {
    await open(['/work/src/a.ts'], []);
    tree().focus();
    await press('ArrowDown');

    expect(await asked()).not.toContain('not saved');
  });
});
