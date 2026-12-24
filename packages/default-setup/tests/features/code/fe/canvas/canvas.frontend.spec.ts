// The code canvas as it is drawn over its surface: what the strip of its tabs does and offers, what is said under them, and
// what is asked before a tab with unsaved text closes. The states are the real ones, and only the editors are not.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePrompts, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import { provide as providePackState } from '#generated/fe.ts';
import { announced, focused, input, mount, press, unmountAll } from '../../../../_support/page.ts';
import { startCode, type CodeSurface } from '../_support/code-surface.ts';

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
const { default: Canvas } = await import('#features/code/fe/canvas/canvas.vue');

const SHELL = {
  at: 'running.connected',
  data: { surfaceIds: [], activeSurfaceId: '', surfaceVisibility: {}, commands: [], panelSizes: {} },
};
const written = vi.fn<(text: string) => Promise<boolean>>(async () => true);

let h: CodeSurface;
let prompts: ReturnType<typeof fakePrompts>;

beforeEach(async () => {
  localStorage.clear();
  prompts = fakePrompts();
  startFeTestRuntime({ prompts, stateSystem: { read: () => SHELL, subscribe: () => () => {}, send() {} } as never });
  // What a browser has and jsdom does not
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal('CSS', { escape: (text: string) => text.replace(/["\\]/g, '\\$&') });
  vi.stubGlobal('electronAPI', { clipboard: { writeText: written } });
  h = await startCode({ baseDirectory: '/work' });
  await mount(Canvas, {}, (app) => providePackState(app, h.sys));
  await settle();
});
afterEach(() => {
  unmountAll();
  h.stop();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/** Opens files as tabs that stay, in this order */
async function open(...files: string[]) {
  for (const path of files) await h.open(path);
  await settle();
}
const strip = () => [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
const nameOf = (tab: HTMLElement) => tab.getAttribute('aria-label')?.split(',')[0];
/** What the tabs are called, in the order they are drawn in */
const drawn = () => strip().map(nameOf);
const tabOf = (named: string) => strip().find((tab) => nameOf(tab) === named)!;
const choose = async (label: string) => {
  byRole('menuitem', label).click();
  await settle();
};
const menuOf = async (named: string) => {
  tabOf(named).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
  return [...document.querySelectorAll('[role^="menuitem"]')].map((one) => one.textContent!.trim());
};
const openMenu = async (named: string, label: string) => {
  await menuOf(named);
  await choose(label);
};
/** What is said under the tabs of the one in front */
const statusBar = () => document.querySelector('.border-t.bg-base')?.textContent?.trim() ?? '';

describe('the tabs', () => {
  it('are moved and closed from the keyboard, with the focus staying among them', async () => {
    await open('/work/a', '/work/b', '/work/c');
    tabOf('a').focus();

    await press('ArrowRight', { altKey: true });
    expect([h.names(), focused(), announced()]).toEqual([['b', 'a', 'c'], 'a', 'a, 2 of 3']);
    await press('Delete');
    await settle();
    expect([h.names(), focused()]).toEqual([['b', 'c'], 'c']);
  });

  it('come up when they are pressed, and stay when they are pressed twice', async () => {
    await open('/work/a');
    h.click('/work/b');
    await h.landed('/work/b', '');
    await settle();
    expect(h.tab('/work/b')).toMatchObject({ isPreview: true });

    tabOf('b').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(h.tab('/work/b').isPreview).toBeFalsy();
    tabOf('a').click();
    expect(h.inFront()).toBe('a');
  });

  it('are pinned and put into groups of different names from their menu', async () => {
    await open('/work/a', '/work/b', '/work/c');
    await openMenu('c', 'Pin');
    expect(drawn(), 'in a row of its own, over the others').toEqual(['c', 'a', 'b']);
    for (const one of ['a', 'b']) {
      h.send({ type: 'GROUP_TAB', id: h.tab(`/work/${one}`).id });
    }
    const names = h.data().tabs.groups.map(({ name }) => name);
    expect(new Set(names).size).toBe(2);
  });

  it('of files offer what can be done with their file', async () => {
    await open('/work/src/a.ts', '/work/b.ts');
    h.close('/work/b.ts');
    await settle();
    const ofFile = ['Copy relative path', 'Reveal in explorer', 'File history', 'Blame', 'Reopen closed tab'];
    expect(await menuOf('a.ts')).toEqual(expect.arrayContaining(ofFile));

    await choose('Copy relative path');
    expect(written.mock.calls).toEqual([['src/a.ts']]);
    await openMenu('a.ts', 'Blame');
    expect(h.latestAsk('readBlame').event).toMatchObject({ directory: '/work', path: 'src/a.ts' });
    await h.latestAsk('readBlame').answer([]);
    await settle();
    await openMenu('a.ts', 'Hide blame');
    await openMenu('a.ts', 'File history');
    expect(h.latestAsk('readHistory').event).toMatchObject({ directory: '/work' });
    expect(h.data().selectedPanel).toBe('commit');
    await openMenu('a.ts', 'Reveal in explorer');
    expect(h.data().selectedPanel).toBe('explorer');

    await openMenu('a.ts', 'Reopen closed tab');
    expect(h.names()).toEqual(['a.ts', 'b.ts']);
    expect(h.inFront()).toBe('b.ts');
  });

  it('of terminals are renamed, moved to the panel and have theirs ended', async () => {
    for (const id of ['Terminal-1', 'Terminal-2']) await h.openTerminal(id);
    await h.listTerminals('Terminal-1', 'Terminal-2');
    await settle();
    strip()[0].focus();
    await press('F2');
    const name = input('Tab name');
    name.value = 'server';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    await press('Enter');
    expect(h.latestAsk('RENAME').event).toMatchObject({ terminalId: 'Terminal-1', customTitle: 'server' });
    h.send({ type: 'terminal.RENAMED', data: { terminalId: 'Terminal-1', customTitle: 'server' } } as never);
    await settle();

    await openMenu('server', 'Kill terminal');
    expect(h.latestAsk('CLOSE').event).toMatchObject({ terminalId: 'Terminal-1' });
    await openMenu('server', 'Move to panel');
    expect(h.names()).toEqual(['zsh']);
    expect(h.data().panelTerminal).toEqual({ id: 'Terminal-1', isExpanded: true });
  });
});

describe('what is said under the tabs', () => {
  it('is what a terminal is called: the name it was given, and its own title again once that is gone', async () => {
    await h.openTerminal('Terminal-1');
    await h.listTerminals('Terminal-1');
    await settle();
    expect(statusBar()).toContain('zsh');

    const rename = async (customTitle: string) => {
      h.send({ type: 'terminal.RENAMED', data: { terminalId: 'Terminal-1', customTitle } } as never);
      await settle();
    };
    await rename('server');
    expect(statusBar()).toContain('server');

    // A renamed terminal keeps its title as it moves, so the news of a move has none to give
    h.send({ type: 'terminal.CWD_CHANGED', data: { terminalId: 'Terminal-1', cwd: '/work/src', title: undefined } } as never);
    await rename('');
    expect(statusBar()).toContain('zsh');
  });

  it('is that a file has changed under what was typed, and takes either', async () => {
    const button = (label: string) => [...document.querySelectorAll('button')].find((one) => one.textContent?.trim() === label);
    await open('/work/a.ts');
    h.type('/work/a.ts', 'typed\n');
    await settle();
    expect(statusBar()).toContain('Modified');
    expect(button('Save')).toBeDefined();
    expect(button('Load changes')).toBeUndefined();

    await h.changedOnDisk('/work/a.ts');
    await h.landed('/work/a.ts', 'by something else\n');
    await settle();
    expect(statusBar()).toContain('External changes detected');
    expect(tabOf('a.ts').querySelector('[aria-label="Changed on disk"]')).not.toBeNull();
    button('Override')!.click();
    expect(h.latestAsk('writeFile').event).toMatchObject({ content: 'typed\n' });
    await h.latestAsk('writeFile').refuse('The disk is full', { kind: 'file', code: 'UNKNOWN' });
    await h.landed('/work/a.ts', 'by something else\n');

    button('Load changes')!.click();
    await settle();
    expect(h.held('/work/a.ts').text?.text).toBe('by something else\n');
    expect(statusBar()).toContain('File refreshed');
  });
});

it('tells of what the terminals could not do', async () => {
  h.tell('terminal', { type: 'terminal.CREATE' });
  await h.latestAsk('CREATE').refuse('Maximum number of terminals (25) reached', { kind: 'limit-reached' });
  await settle();
  expect(prompts.notices).toMatchObject([{ kind: 'error', text: 'Maximum number of terminals (25) reached' }]);
});

describe('closing a tab with text nobody saved', () => {
  const dialog = () => document.querySelector('[role="alertdialog"]');
  const answer = async (label: string) => {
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
    h.type('/work/a.ts', 'typed, not saved\n');
    await settle();
    tabOf('a.ts').querySelector('button')!.click();
    await settle();
  });

  it('asks first, naming the file, and keeps the tab when the close is cancelled', async () => {
    expect(dialog()?.textContent).toContain('a.ts');

    await answer('Cancel');

    expect(dialog()).toBeNull();
    expect(h.held('/work/a.ts').text?.text).toBe('typed, not saved\n');
  });

  it('closes it without a write when told not to save', async () => {
    await answer("Don't save");

    expect(h.names()).toEqual(['b.ts']);
    expect(h.asksOf('writeFile')).toEqual([]);
  });

  it('closes it once the text is written', async () => {
    await answer('Save');
    expect(h.names()).toContain('a.ts');
    const write = h.latestAsk('writeFile');
    expect(write.event).toMatchObject({ path: '/work/a.ts', content: 'typed, not saved\n' });

    await write.answer(undefined);
    await settle();

    expect(h.names()).toEqual(['b.ts']);
    expect(dialog()).toBeNull();
  });

  it('stays open and says why when the write is refused', async () => {
    await answer('Save');
    await h.latestAsk('writeFile').refuse('The disk is full', { kind: 'file', code: 'UNKNOWN' });
    await settle();

    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toContain('The disk is full');
    expect(h.held('/work/a.ts').text?.text).toBe('typed, not saved\n');
  });
});

describe('quick open', () => {
  it('walks its files from the field, naming the one it is on, and gives the focus back when Escape closes it', async () => {
    const before = document.body.appendChild(document.createElement('button'));
    before.focus();
    h.send({ type: 'SHOW_QUICK_OPEN' });
    await h.latestAsk('findFiles').answer(['/work/a.ts', '/work/b.ts']);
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
