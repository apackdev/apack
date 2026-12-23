// The code canvas as it is drawn over its surface: where a tab goes along the bar by mouse and by key, and what is asked
// before a tab with unsaved text closes. The surface and its children are the real ones, and only the editors are not.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h as render, nextTick, type App } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { provide as providePackState } from '#generated/state-fe.ts';
import { useGestureKeys } from '@apackdev/ui/composables/useGestureKeys';
import { startMachine } from '../_support/asks.ts';
import { announced, focused, press, pressMenuKey } from '../../../../_support/page.ts';

const nothing = vi.hoisted(() => () => ({ default: { render: () => null } }));
vi.mock('#features/code/fe/canvas/TextEditor.vue', nothing);
vi.mock('@apackdev/ui/design/DiffEditor', nothing);
vi.mock('#features/code/fe/canvas/TerminalView.vue', nothing);
vi.mock('@apackdev/ui/components/tiptap/TiptapEditor', nothing);
vi.mock('#features/code/fe/utils/terminal-pool.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#features/code/fe/utils/terminal-pool.ts')>()),
  terminalPool: {
    dispose: vi.fn(),
    describe: vi.fn(),
    syncProcesses: vi.fn(),
    disposeAll: vi.fn(),
    setCopyOnSelect: vi.fn(),
    setViewSettings: vi.fn(),
  },
}));

const codeState = (await import('#features/code/fe/state.ts')).default;
const { default: Canvas } = await import('#features/code/fe/canvas/canvas.vue');

const SHELL = {
  at: 'running.connected',
  data: { surfaceIds: [], activeSurfaceId: '', surfaceVisibility: {}, commands: [], panelSizes: {} },
};
const TAB_WIDTH = 100;
const started = () => startMachine(codeState, { id: 'default-setup/code' });

let h: ReturnType<typeof started>;
let app: App | undefined;

const settle = async () => {
  for (let i = 0; i < 4; i += 1) await nextTick();
};

beforeEach(async () => {
  localStorage.clear();
  startFeTestRuntime({ stateSystem: { read: () => SHELL, subscribe: () => () => {}, send() {} } as never });
  // Labels and tabs are 100px wide, so the nth of a row spans n*100 to n*100+100
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const drawn = [...(this.closest('[data-container]')?.querySelectorAll('.group-label, .tab-item') ?? [])];
    return new DOMRect(Math.max(0, drawn.indexOf(this)) * TAB_WIDTH, 0, TAB_WIDTH, 40);
  });
  // What a browser has and jsdom does not
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal('CSS', { escape: (text: string) => text.replace(/["\\]/g, '\\$&') });
  h = started();
  h.send({ type: 'SURFACE_STARTED', ownsAppLayout: true });
  await h.latestAsk('GET_CODE_START').answer({ baseDirectory: '/work' });
  app = createApp({
    setup: () => {
      useGestureKeys();
    },
    render: () => render(Canvas),
  });
  providePackState(app, h.sys);
  app.mount(document.body.appendChild(document.createElement('div')));
  await settle();
});
afterEach(() => {
  app?.unmount();
  h.stop();
  stopFeTestRuntime();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const data = () => h.read().data;
const paths = () => data().openFiles.map((file) => file.path);
const groupOf = (path: string) =>
  data().tabGroups.find((group) => group.id === data().openFiles.find((file) => file.path === path)?.groupId)?.name;

/** Opens files as tabs that stay, in this order */
async function open(...files: string[]) {
  for (const path of files) {
    h.send({
      type: 'ADD_TAB',
      tab: { path, content: 'on disk\n', originalContent: 'on disk\n', modified: false, language: 'plaintext' },
    } as never);
    h.send({ type: 'PROMOTE_PREVIEW_TAB', path });
  }
  await settle();
}
async function group(name: string, ...tabPaths: string[]) {
  h.send({ type: 'CREATE_GROUP', name, tabPaths });
  await settle();
}

const row = (name: 'pinned' | 'main') => document.querySelector<HTMLElement>(`[data-container="${name}"]`)!;
const tabOf = (path: string) =>
  [...document.querySelectorAll<HTMLElement>('.tab-item')].find((el) => el.querySelector(`[title="${path}"]`))!;
const labelOf = (name: string) => [...document.querySelectorAll<HTMLElement>('.group-label')].find((el) => el.textContent?.includes(name))!;

async function drag(type: string, target: Element, clientX = 0) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    clientX: { value: clientX },
    relatedTarget: { value: null },
    dataTransfer: { value: { setData() {}, types: [] } },
  });
  target.dispatchEvent(event);
  await settle();
}
/** Picks a tab up, holds it at `x` of a row and lets go there */
async function carry(path: string, to: 'pinned' | 'main', x: number) {
  await drag('dragstart', tabOf(path));
  await drag('dragover', row(to), x);
  await drag('drop', row(to), x);
}

describe('dragging a tab along the bar', () => {
  it('puts it where it is let go among the tabs of a group', async () => {
    await open('/work/a', '/work/b', '/work/c');
    await group('Work', '/work/a', '/work/b');
    // The row: the group's label, a, b, c

    await carry('/work/c', 'main', 210);

    expect(paths()).toEqual(['/work/a', '/work/c', '/work/b']);
    expect(groupOf('/work/c')).toBe('Work');
  });

  it('takes it out of the group it was in, and that group with it when it was the last', async () => {
    await open('/work/a', '/work/b', '/work/c');
    await group('Work', '/work/a', '/work/b');
    await group('Other', '/work/c');
    // The row: Work's label, a, b, Other's label, c

    await carry('/work/c', 'main', 110);

    expect(paths()).toEqual(['/work/c', '/work/a', '/work/b']);
    expect(data().tabGroups.map(({ name }) => name)).toEqual(['Work']);
  });

  it('takes a pinned tab into a group of the main row, and one of the main row into a pinned group', async () => {
    await open('/work/a', '/work/b', '/work/p');
    h.send({ type: 'PIN_TAB', path: '/work/p' });
    await group('Work', '/work/a', '/work/b');

    await carry('/work/p', 'main', 290);
    expect(paths()).toEqual(['/work/a', '/work/b', '/work/p']);
    expect(data().openFiles.at(-1)).toMatchObject({ isPinned: false });
    expect(groupOf('/work/p')).toBe('Work');

    await open('/work/d');
    h.send({ type: 'PIN_GROUP', groupId: data().tabGroups[0]!.id });
    await settle();
    await carry('/work/d', 'pinned', 110);
    expect(paths()).toEqual(['/work/d', '/work/a', '/work/b', '/work/p']);
    expect(data().openFiles[0]).toMatchObject({ isPinned: true });
    expect(groupOf('/work/d')).toBe('Work');
  });

  it('moves it along its own row, and pins and unpins it beside the tab it is let go at', async () => {
    await open('/work/a', '/work/b', '/work/c');

    await carry('/work/a', 'main', 280);
    expect(paths()).toEqual(['/work/b', '/work/c', '/work/a']);

    h.send({ type: 'PIN_TAB', path: '/work/b' });
    await settle();
    await carry('/work/a', 'pinned', 10);
    expect(paths()).toEqual(['/work/a', '/work/b', '/work/c']);
    expect(data().openFiles.map((file) => Boolean(file.isPinned))).toEqual([true, true, false]);

    await carry('/work/b', 'main', 90);
    expect(paths()).toEqual(['/work/a', '/work/c', '/work/b']);
    expect(data().openFiles.map((file) => Boolean(file.isPinned))).toEqual([true, false, false]);
  });

  it('opens a collapsed group it is held over, and joins it when it is let go on the label', async () => {
    await open('/work/a', '/work/b');
    await group('Work', '/work/a');
    h.send({ type: 'TOGGLE_GROUP_COLLAPSE', groupId: data().tabGroups[0]!.id });
    await settle();

    await drag('dragstart', tabOf('/work/b'));
    await drag('dragover', labelOf('Work'));
    await drag('dragover', labelOf('Work'));
    expect(data().tabGroups[0]).toMatchObject({ isCollapsed: false });

    await drag('drop', labelOf('Work'));
    expect(groupOf('/work/b')).toBe('Work');
  });
});

describe('the tab bar from the keyboard', () => {
  const nameOf = (path: string) => tabOf(path).querySelector<HTMLElement>('[data-tab-name]')!;
  const shown = () => [...document.querySelectorAll('[data-tab-name]')].map((name) => name.textContent);

  it('moves a tab among the ones beside it and closes it, with the focus staying in the bar', async () => {
    await open('/work/a', '/work/b', '/work/c');
    nameOf('/work/a').focus();

    await press('ArrowRight', { altKey: true });
    expect([paths(), focused(), announced()]).toEqual([['/work/b', '/work/a', '/work/c'], 'a', 'a, 2 of 3']);
    await press('Delete');
    await settle();
    expect([paths(), focused()]).toEqual([['/work/b', '/work/c'], 'c']);

    h.send({ type: 'PIN_TAB', path: '/work/c' });
    await settle();
    nameOf('/work/c').focus();
    await press('Delete');
    expect(shown(), 'a pinned tab stays').toEqual(['c', 'b']);
  });

  it('keeps a preview from its menu', async () => {
    h.send({
      type: 'ADD_TAB',
      tab: { path: '/work/a', content: '', originalContent: '', modified: false, language: 'plaintext' },
    } as never);
    await settle();
    expect(data().openFiles[0]).toMatchObject({ isPreview: true });
    nameOf('/work/a').focus();

    await pressMenuKey();
    await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent?.trim() === 'Keep open')!.focus();
    await press('Enter');
    expect(data().openFiles[0]?.isPreview).toBeFalsy();
  });
});

describe('what a terminal is called under the tabs', () => {
  const statusBar = () => document.querySelector('.border-t')?.textContent?.trim();
  const terminal = { id: 't-1', title: 'work', cwd: '/work', pid: 1, active: true, generation: 1 };

  it('is the name it was given, and its own title again once that is gone', async () => {
    h.send({ type: 'TERMINAL_CREATED_FOR_WINDOW', terminalInfo: terminal, target: 'tab' } as never);
    await settle();
    expect(statusBar()).toContain('work');

    h.send({ type: 'terminal.RENAMED', data: { terminalId: 't-1', customTitle: 'server' } });
    await settle();
    expect(statusBar()).toContain('server');

    // A renamed terminal keeps its title as it moves, so the news of a move has none to give
    h.send({ type: 'terminal.CWD_CHANGED', data: { terminalId: 't-1', cwd: '/work/src', title: undefined } });
    h.send({ type: 'terminal.RENAMED', data: { terminalId: 't-1', customTitle: '' } });
    await settle();
    expect(statusBar()).toContain('work');
  });
});

describe('closing a tab with text nobody saved', () => {
  const dialog = () => document.querySelector('[role="dialog"], [role="alertdialog"]');
  const choose = async (label: string) => {
    const button = [...dialog()!.querySelectorAll('button')].find((el) => el.textContent?.trim() === label);
    if (!button)
      throw new Error(
        `no ${label} button; there are ${[...dialog()!.querySelectorAll('button')].map((el) => el.textContent?.trim()).join(', ')}`,
      );
    button.click();
    await settle();
  };
  beforeEach(async () => {
    await open('/work/a.ts', '/work/b.ts');
    h.send({ type: 'UPDATE_TAB_CONTENT', path: '/work/a.ts', content: 'typed, not saved\n' });
    await settle();
    tabOf('/work/a.ts').querySelector('button')!.click();
    await settle();
  });

  it('asks first, naming the file, and keeps the tab when the close is cancelled', async () => {
    expect(dialog()?.textContent).toContain('a.ts');

    await choose('Cancel');

    expect(dialog()).toBeNull();
    expect(data().openFiles[0]).toMatchObject({ path: '/work/a.ts', content: 'typed, not saved\n' });
  });

  it('closes it without a write when told not to save', async () => {
    await choose("Don't save");

    expect(paths()).toEqual(['/work/b.ts']);
    expect(h.asksOf('explorer.WRITE_FILE')).toEqual([]);
  });

  it('closes it once the text is written', async () => {
    await choose('Save');
    expect(paths()).toContain('/work/a.ts');
    const write = h.latestAsk('explorer.WRITE_FILE');
    expect(write.event).toMatchObject({ path: '/work/a.ts', content: 'typed, not saved\n' });

    await write.answer({ path: '/work/a.ts', modifiedAt: new Date(0) });
    await settle();

    expect(paths()).toEqual(['/work/b.ts']);
  });

  it('stays open and says why when the write is refused', async () => {
    await choose('Save');
    await h.latestAsk('explorer.WRITE_FILE').refuse('The disk is full', { kind: 'file', code: 'UNKNOWN', path: '/work/a.ts' });
    await settle();

    expect(document.querySelector('[role="alert"]')?.textContent).toContain('The disk is full');
    expect(data().openFiles[0]).toMatchObject({ path: '/work/a.ts', content: 'typed, not saved\n' });
  });
});

describe('quick open', () => {
  it('walks its files from the field, naming the one it is on, and gives the focus back when Escape closes it', async () => {
    const before = document.body.appendChild(document.createElement('button'));
    before.focus();
    h.send({ type: 'SHOW_QUICK_OPEN' });
    await h
      .latestAsk('explorer.QUICK_OPEN_SEARCH')
      .answer(['a.ts', 'b.ts'].map((name) => ({ name, path: `/work/${name}`, relativePath: name, type: 'file', extension: 'ts' })));
    await settle();
    const field = document.querySelector<HTMLInputElement>('[role="combobox"][aria-label="Search files by name"]')!;
    const current = () => document.getElementById(field.getAttribute('aria-activedescendant') ?? '')?.textContent?.trim();
    const key = async (name: string) => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
      await settle();
    };
    expect(document.activeElement).toBe(field);
    expect(current()).toContain('a.ts');
    await key('ArrowDown');
    expect(current()).toContain('b.ts');

    await key('Escape');
    await vi.waitFor(() => expect(document.activeElement).toBe(before));
  });
});
