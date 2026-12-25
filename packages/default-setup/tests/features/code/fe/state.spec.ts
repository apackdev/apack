// The Code surface as a window starts it: the tabs of the last time, which window stores them, and what its settings, its
// commands and its panels do with it. What happens to an open file is in `open-files.spec.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { surfaceStorage } from '@apackdev/sdk/fe';
import { state, type HandleOf } from '@apackdev/state';
import { fakePrompts, fakeSettings, startFeTestRuntime, stopFeTestRuntime, type FakePrompts } from '@apackdev/sdk/testing';
import { ref } from '#generated/ref.ts';
import type { terminalState } from '#features/code/fe/features/terminal/state.ts';
import type { TerminalSettings } from '#features/terminal/be/types.ts';
import { aTerminal, FOLDER, startCode, type CodeSurface } from './_support/code-surface.ts';

vi.mock('#features/code/fe/utils/terminal-pool.ts', async (importOriginal) => ({
  // The real `viewSettingsOf` is the mapping under test; only the pool is replaced
  ...(await importOriginal<typeof import('#features/code/fe/utils/terminal-pool.ts')>()),
  terminalPool: {
    dispose: vi.fn(),
    syncProcesses: vi.fn(),
    disposeAll: vi.fn(),
    setCopyOnSelect: vi.fn(),
    setViewSettings: vi.fn(),
    isShown: vi.fn(() => false),
    isTypedIn: vi.fn(() => false),
    askForKeys: vi.fn(() => 1),
    focus: vi.fn(),
  },
}));
const { terminalPool } = await import('#features/code/fe/utils/terminal-pool.ts');

const storage = surfaceStorage(ref('code'));
const stored = (): {
  active?: string;
  tabs: { id: string; path?: string; isPinned?: boolean; group?: string }[];
  groups: { id: string }[];
} => JSON.parse(storage.get('open-tabs') ?? '{"tabs":[],"groups":[]}');

/** The settings as the window has them, and what a person chooses of the terminals' on their page */
let settings: ReturnType<typeof fakeSettings>;
const choose = (terminal: Partial<TerminalSettings>) => settings.set({ features: { 'default-setup/terminal': terminal } });
const openWindow = (prompts: FakePrompts = fakePrompts()) => {
  stopFeTestRuntime();
  startFeTestRuntime({ prompts, settings });
};

/** Every surface a case started, stopped when it ends: a running surface holds listeners on the window */
const running: CodeSurface[] = [];
const start = async (options?: Parameters<typeof startCode>[0]) => {
  const h = await startCode(options);
  running.push(h);
  return h;
};
/** Stands in for the shell of the window: what the surface asks of it */
function shellOf({ sys }: CodeSurface) {
  type Asked = { type: 'SHOW_SIDE_PANEL' } | { type: 'OPEN_PALETTE'; within?: string };
  const asked: Asked[] = [];
  const hear = (event: Asked) => void asked.push(event);
  sys.start('host/application', state<{}, Asked>()({ on: { SHOW_SIDE_PANEL: hear, OPEN_PALETTE: hear } }));
  return asked;
}
/** The terminals that were given the keys */
const typedInto = () => vi.mocked(terminalPool.focus).mock.calls.map(([id]) => id);
/** The window is gone, with nothing of it left but what it stored */
const close = (h: CodeSurface) => {
  running.splice(running.indexOf(h), 1);
  h.stop();
};

beforeEach(() => {
  localStorage.clear();
  settings = fakeSettings();
  openWindow();
});
afterEach(() => {
  for (const h of running.splice(0)) h.stop();
  stopFeTestRuntime();
  // Stopping a surface disposes its pool, which is one case's subject and no other's
  vi.mocked(terminalPool.disposeAll).mockClear();
  vi.mocked(terminalPool.focus).mockClear();
});

describe('the tabs of the last time', () => {
  /** A window that had a file in front, another file, a terminal that is pinned and in a group, and a change */
  async function left() {
    const h = await start();
    await h.openTerminal('Terminal-1');
    h.send({ type: 'GROUP_TAB', id: 'Terminal-1' });
    h.send({ type: 'CHANGE_GROUP', id: h.data().tabs.groups[0].id, change: { isPinned: true } });
    await h.open('/work/c.ts');
    await h.open('/work/a.ts');
    h.type('/work/a.ts', 'typed, not saved\n');
    h.send({ type: 'OPEN_DIFF', folder: FOLDER, path: 'b.ts', isStaged: true });
    h.send({ type: 'SELECT_TAB', id: h.tab('/work/a.ts').id });
    close(h);
  }

  it('are there at once, as they were, and are read anew', async () => {
    await left();
    const h = await start();

    expect(h.names(), 'a change was one of what the repository was at').toEqual(['zsh', 'c.ts', 'a.ts']);
    expect(h.inFront()).toBe('a.ts');
    expect(h.tab('Terminal-1')).toMatchObject({ isPinned: true, group: h.data().tabs.groups[0].id });
    expect(h.asksOf('readFile').map(({ event }) => event.path)).toEqual(['/work/c.ts', '/work/a.ts']);
    await h.landed('/work/a.ts', 'on disk\n');
    expect(h.held('/work/a.ts').text, 'what nobody saved went with the window').toMatchObject({ text: 'on disk\n', base: 'on disk\n' });
    expect(h.tab('/work/a.ts').isUnsaved).toBeFalsy();
  });

  it('stay for as long as their terminals and their files are on their way, and are stored meanwhile', async () => {
    await left();
    const h = await start();
    await h.landed('/work/a.ts', 'on disk\n');
    h.close('/work/a.ts');

    expect(stored().tabs.map(({ id, path }) => path ?? id)).toEqual(['Terminal-1', '/work/c.ts']);
    expect(stored().groups).toHaveLength(1);
    // The terminals are answered for once they are back, however long that takes
    await h.listTerminals('Terminal-1');
    expect(h.names()).toEqual(['zsh', 'c.ts']);
  });

  it('go where what they are of is gone by now, but for the one in front, which says so', async () => {
    const h = await start();
    for (const path of ['/work/a.ts', '/work/b.ts']) await h.open(path);
    await h.openTerminal('Terminal-1');
    h.send({ type: 'SELECT_TAB', id: h.tab('/work/b.ts').id });
    close(h);

    const again = await start();
    for (const path of ['/work/a.ts', '/work/b.ts'])
      await again.latestOf('readFile', path).refuse('File not found', { kind: 'file', code: 'NOT_FOUND' });
    await again.listTerminals();

    expect(again.names()).toEqual(['b.ts']);
    expect(again.held('/work/b.ts').failure).toBe('File not found');
    expect(stored().tabs.map(({ path }) => path)).toEqual(['/work/b.ts']);
  });

  it('are all still there when the terminals could not be listed', async () => {
    await left();
    const h = await start();
    h.tell('terminal', { type: 'terminal.REFRESH_LIST' });
    await h.latestAsk('LIST').refuse('The terminal broker is not running');

    expect(h.names()).toEqual(['zsh', 'c.ts', 'a.ts']);
  });

  it('say why where one of them can’t be read, and are read again when they come up', async () => {
    const h = await start();
    for (const path of ['/work/a.ts', '/work/b.ts']) await h.open(path);
    close(h);
    const again = await start();
    await again.latestOf('readFile', '/work/a.ts').refuse('Permission denied', { kind: 'file', code: 'PERMISSION_DENIED' });

    expect(again.names()).toEqual(['a.ts', 'b.ts']);
    expect(again.held('/work/a.ts').failure).toBe('Permission denied');
  });
});

describe('showing a terminal that needs the person', () => {
  it('goes to its tab, where it has one', async () => {
    const h = await start();
    const asked = shellOf(h);
    await h.openTerminal('Terminal-1');
    await h.open('/work/b.ts');
    vi.mocked(terminalPool.focus).mockClear();

    h.send({ type: 'SHOW_TERMINAL', terminalId: 'Terminal-1' });

    expect(h.data().tabs.active).toBe('Terminal-1');
    expect(typedInto()).toEqual(['Terminal-1']);
    expect(h.data().panelTerminal).toEqual({ isExpanded: false });
    expect(asked).toEqual([]);
  });

  it('opens the panel on it otherwise, whichever terminal was there, and the side panel that is in', async () => {
    const h = await start();
    const asked = shellOf(h);
    await h.listTerminals('Terminal-1', 'Terminal-2');
    expect(h.data().panelTerminal).toEqual({ id: 'Terminal-1', isExpanded: false });

    h.send({ type: 'SHOW_TERMINAL', terminalId: 'Terminal-2' });
    expect(h.data().panelTerminal).toEqual({ id: 'Terminal-2', isExpanded: true });
    expect(asked).toEqual([{ type: 'SHOW_SIDE_PANEL' }]);
    expect(typedInto()).toEqual(['Terminal-2']);

    h.send({ type: 'SHOW_TERMINAL', terminalId: 'Terminal-2' });
    expect(h.data().panelTerminal.isExpanded, 'asked again, it stays open').toBe(true);
  });

  it('is what the panel shows the next time too, as open as it was left', async () => {
    const h = await start();
    h.send({ type: 'SHOW_TERMINAL', terminalId: 'Terminal-2' });
    close(h);
    expect((await start()).data().panelTerminal).toEqual({ id: 'Terminal-2', isExpanded: true });
  });
});

describe('a preview', () => {
  const withPreview = async () => {
    const h = await start({ settings: { enablePreview: true } });
    h.click('/work/a.ts');
    await h.landed('/work/a.ts', 'on disk\n');
    expect(h.tab('/work/a.ts').isPreview).toBe(true);
    return h;
  };

  it('stays where a terminal is opened in a tab, a new one or one of the panel', async () => {
    const h = await withPreview();
    await h.openTerminal('Terminal-1');
    await h.listTerminals('Terminal-1', 'Terminal-2');
    h.send({ type: 'OPEN_TERMINAL_IN_TAB', terminalId: 'Terminal-2' });

    expect(h.names()).toEqual(['a.ts', 'zsh', 'zsh']);
    expect(h.tab('/work/a.ts').isPreview).toBe(true);
    expect(h.tab('Terminal-2').isPreview).toBeFalsy();
  });
});

describe('moving a terminal from a tab into the panel', () => {
  it('takes the group along that it was alone in', async () => {
    const h = await start();
    await h.openTerminal('Terminal-1');
    h.send({ type: 'GROUP_TAB', id: 'Terminal-1' });
    expect(h.data().tabs.groups).toHaveLength(1);

    h.send({ type: 'MOVE_TERMINAL_TO_PANEL', terminalId: 'Terminal-1' });

    expect(h.data().tabs).toMatchObject({ tabs: [], groups: [], closed: [] });
    expect(h.data().panelTerminal).toEqual({ id: 'Terminal-1', isExpanded: true });
  });
});

describe('which window keeps the layout', () => {
  it('stores nothing when the shell says another window keeps it', async () => {
    const h = await start();
    await h.open('/src/a.ts');

    const popout = await start({ ownsAppLayout: false });
    expect(popout.names()).toEqual(['a.ts']);
    await popout.open('/src/b.ts');
    popout.close('/src/a.ts');

    expect(stored().tabs.map(({ path }) => path)).toEqual(['/src/a.ts']);
  });
});

describe('the terminal pool the code surface holds', () => {
  it('is left alone while the surface runs, and disposed when it stops, which is when the shell replaces this frontend', async () => {
    const h = await start();
    await h.open('/src/a.ts');
    expect(terminalPool.disposeAll, 'a running surface disposed the emulators it is drawing with').not.toHaveBeenCalled();

    close(h);

    expect(terminalPool.disposeAll, 'the stopped surface left its emulators in the window').toHaveBeenCalledTimes(1);
  });
});

describe("the terminals' settings reaching the terminals", () => {
  const CHOSEN = { copyOnSelect: true, cursorInactiveStyle: 'underline', linkPreview: 'all', bell: 'flash' } as const;
  /** Whether that terminal is painted for its bell now */
  const flashes = (h: CodeSurface, id: string) => {
    const signals = h.sys.child(h.childHandle('terminal') as HandleOf<typeof terminalState>, 'signals', id);
    return h.sys.read(signals)!.armed.flash;
  };

  it('gives the terminal pool what was chosen before the surface starts', async () => {
    choose(CHOSEN);
    await start();
    expect(terminalPool.setCopyOnSelect).toHaveBeenLastCalledWith(true);
    expect(terminalPool.setViewSettings).toHaveBeenLastCalledWith({ cursorInactive: 'underline', linkPreview: 'all' });
  });

  it('gives a change made while Code is open to the terminal pool and to the bell', async () => {
    const h = await start();
    await h.listTerminals('Terminal-1', 'Terminal-2');
    choose({ bell: 'mark' });
    h.send({ type: 'terminal.BELL', data: { terminalId: 'Terminal-1', bellId: '1' } });
    expect(flashes(h, 'Terminal-1'), 'a bell that only marks').toBe(false);

    choose(CHOSEN);
    expect(terminalPool.setCopyOnSelect).toHaveBeenLastCalledWith(true);
    expect(terminalPool.setViewSettings).toHaveBeenLastCalledWith({ cursorInactive: 'underline', linkPreview: 'all' });
    h.send({ type: 'terminal.BELL', data: { terminalId: 'Terminal-2', bellId: '2' } });
    expect([flashes(h, 'Terminal-1'), flashes(h, 'Terminal-2')]).toEqual([false, true]);
  });

  it('follows them until the surface stops, and leaves nobody listening', async () => {
    const listening = new Set<() => void>();
    const { subscribe } = settings;
    settings.subscribe = (listener) => {
      const stop = subscribe(listener);
      listening.add(listener);
      return () => {
        listening.delete(listener);
        stop();
      };
    };
    const h = await start();
    expect(listening.size, 'a running surface follows them').toBeGreaterThan(0);

    close(h);
    expect(listening.size).toBe(0);
    vi.mocked(terminalPool.setCopyOnSelect).mockClear();
    choose(CHOSEN);
    expect(terminalPool.setCopyOnSelect).not.toHaveBeenCalled();
  });
});

describe('starting over a folder', () => {
  it("has each panel ask about the folder the start names, which is the surface's by the time they ask", async () => {
    const h = await start({ baseDirectory: '/work' });
    expect(h.latestAsk('findRepositories').event, 'the commit panel asks for the repositories under it').toMatchObject({ under: '/work' });

    expect(h.asksOf('checkAccess'), 'GitHub is asked nothing before the pull requests are looked at').toEqual([]);
    h.send({ type: 'SELECT_PANEL', panel: 'pr' });
    expect(h.latestAsk('checkAccess').event).toMatchObject({ directory: '/work' });
  });

  it('has what is open read anew where the window was away, and not what is still waited for', async () => {
    const h = await start();
    for (const path of [`${FOLDER}/a.ts`, `${FOLDER}/b.ts`]) await h.open(path);
    await h.latestOf('waitForChange', `${FOLDER}/a.ts`).refuse('The app is gone', { kind: 'disconnected' });
    const reads = () => h.asksOf('readFile').map(({ event }) => event.path);
    const before = reads().length;

    h.send({ type: 'BASE_DIRECTORY_CHANGED', baseDirectory: FOLDER });
    await h.latestAsk('GET_CODE_START').answer({ baseDirectory: FOLDER, openedDirectory: FOLDER });

    expect(reads().slice(before)).toEqual([`${FOLDER}/a.ts`]);
    expect(h.revealed()).toBe(`${FOLDER}/b.ts`);
  });

  it('hears the ask made last: one still under way when the directory moves is stopped, and its answer changes nothing', async () => {
    const h = await start();
    h.send({ type: 'BASE_DIRECTORY_CHANGED', baseDirectory: '/first' });
    const first = h.latestAsk('GET_CODE_START');
    h.send({ type: 'BASE_DIRECTORY_CHANGED', baseDirectory: '/second' });
    expect(first.stopped).toBe(true);

    await h.latestAsk('GET_CODE_START').answer({ baseDirectory: '/second' });
    await first.answer({ baseDirectory: '/first' });

    expect(h.data().baseDirectory, 'the stopped ask is not heard after it').toBe('/second');
  });
});

it('searches in one folder, and in all of them for the folder that is open', async () => {
  const h = await start({ baseDirectory: '/work' });
  const lookedIn = () => (h.child('search') as { data: { options: { includePattern: string } } }).data.options.includePattern;

  h.send({ type: 'SEARCH_IN_FOLDER', folder: '/work/src/app' });
  expect(h.data().selectedPanel).toBe('search');
  expect(lookedIn()).toBe('src/app/**');

  h.send({ type: 'SEARCH_IN_FOLDER', folder: '/work' });
  expect(lookedIn()).toBe('');
});

describe('its commands', () => {
  it('have the search across everything opened on its files', async () => {
    const h = await start();
    const asked = shellOf(h);
    h.send({ type: 'GO_TO_FILE' });
    expect(asked).toEqual([{ type: 'OPEN_PALETTE', within: ref('code') }]);
  });

  it('go to a panel with the side panel in, which may have been hidden', async () => {
    const h = await start();
    const asked = shellOf(h);
    const goneToBy = (type: 'NAVIGATE_PREV_PANEL' | 'NAVIGATE_NEXT_PANEL' | 'FOCUS_SEARCH') => {
      asked.length = 0;
      h.send({ type });
      expect(asked).toEqual([{ type: 'SHOW_SIDE_PANEL' }]);
      return h.data().selectedPanel;
    };
    expect(goneToBy('NAVIGATE_PREV_PANEL'), 'before the first is the last').toBe('pr');
    expect(goneToBy('NAVIGATE_NEXT_PANEL')).toBe('explorer');
    expect(goneToBy('NAVIGATE_NEXT_PANEL')).toBe('search');
    expect(goneToBy('NAVIGATE_NEXT_PANEL')).toBe('commit');
    expect(goneToBy('FOCUS_SEARCH')).toBe('search');
  });

  it('show the terminal, made where there is none, and hide it once it is seen', async () => {
    const h = await start({ baseDirectory: '/work' });
    const asked = shellOf(h);
    const press = (seen?: string) => {
      asked.length = 0;
      vi.mocked(terminalPool.isShown).mockImplementation((id) => id === seen);
      h.send({ type: 'OPEN_TERMINAL' });
      return h.data().panelTerminal;
    };
    expect(press().isExpanded).toBe(true);
    expect(asked).toEqual([{ type: 'SHOW_SIDE_PANEL' }]);
    expect(h.latestAsk('CREATE').event).toMatchObject({ cwd: '/work' });
    await h.latestAsk('CREATE').answer(aTerminal('Terminal-1'));
    vi.mocked(terminalPool.focus).mockClear();

    expect(press(), 'open as it is, the side panel around it was hidden').toEqual({ id: 'Terminal-1', isExpanded: true });
    expect(asked).toEqual([{ type: 'SHOW_SIDE_PANEL' }]);
    expect(typedInto(), 'who opens it types elsewhere').toEqual(['Terminal-1']);
    expect(press('Terminal-1')).toEqual({ id: 'Terminal-1', isExpanded: false });
    expect(asked).toEqual([]);
    expect(typedInto(), 'it was hidden').toHaveLength(1);
    expect(press()).toEqual({ id: 'Terminal-1', isExpanded: true });
    expect(asked).toEqual([{ type: 'SHOW_SIDE_PANEL' }]);
    expect(h.asksOf('CREATE')).toHaveLength(1);
  });

  it('make a terminal in a tab, and bring back what was closed last', async () => {
    const h = await start({ baseDirectory: '/work' });
    h.send({ type: 'OPEN_TERMINAL_TAB' });
    expect(h.latestAsk('CREATE').event).toMatchObject({ cwd: '/work' });
    await h.latestAsk('CREATE').answer(aTerminal('Terminal-1'));
    expect(h.inFront()).toBe('zsh');

    await h.open('/work/a.ts');
    h.send({ type: 'CLOSE_ACTIVE_TAB' });
    expect(h.names()).toEqual(['zsh']);
    h.send({ type: 'REOPEN_TAB' });
    expect(h.names()).toEqual(['zsh', 'a.ts']);
  });
});

it('has the files remembered that a person opens, by their whole paths, and not those of the last time', async () => {
  const remembered = (h: CodeSurface) => h.asksOf('fileOpened').map(({ event }) => event.path);
  const h = await start();
  await h.open('/work/a.ts');
  h.click('/work/a.ts');
  h.send({ type: 'OPEN_FILE', path: 'src/b.ts', checkoutOf: FOLDER });
  await h.latestAsk('resolvePath').answer('/work/src/b.ts');
  expect(remembered(h)).toEqual(['/work/a.ts', '/work/a.ts', '/work/src/b.ts']);

  close(h);
  expect(remembered(await start())).toEqual([]);
});

describe('closing the tab of a terminal', () => {
  const settled = () => new Promise((done) => setTimeout(done, 0));
  /** A window with a terminal in a tab, whose person answers so when they are asked */
  const withTerminal = async (confirm: boolean, chosen: Partial<TerminalSettings> = {}) => {
    const prompts = fakePrompts({ confirm });
    openWindow(prompts);
    const h = await start();
    choose(chosen);
    await h.openTerminal('Terminal-1');
    await h.listTerminals('Terminal-1', 'Terminal-2');
    return { h, prompts, ended: () => h.asksOf('CLOSE').map(({ event }) => event.terminalId) };
  };

  it('ends the terminal once that is confirmed, by its own close and by the key', async () => {
    const { h, prompts, ended } = await withTerminal(true);
    h.close('Terminal-1');
    expect(h.names(), 'nothing is closed before the answer').toEqual(['zsh']);
    await settled();

    expect(prompts.confirmations).toMatchObject([{ title: 'Close terminal “zsh”?', danger: true }]);
    expect(h.names()).toEqual([]);
    expect(ended()).toEqual(['Terminal-1']);
  });

  it('leaves both when the answer is no', async () => {
    const { h, prompts, ended } = await withTerminal(false);
    h.send({ type: 'CLOSE_ACTIVE_TAB' });
    await settled();

    expect(prompts.confirmations).toHaveLength(1);
    expect(h.names()).toEqual(['zsh']);
    expect(ended()).toEqual([]);
  });

  it('does not ask when `confirmClose` is off', async () => {
    const { h, prompts, ended } = await withTerminal(false, { confirmClose: false });
    h.close('Terminal-1');

    expect(prompts.confirmations).toEqual([]);
    expect(h.names()).toEqual([]);
    expect(ended()).toEqual(['Terminal-1']);
  });

  it('leaves the terminal running when `closeOnTabClose` is off, which the panel then shows', async () => {
    const { h, prompts, ended } = await withTerminal(true, { closeOnTabClose: false });
    h.close('Terminal-1');
    await h.listTerminals('Terminal-1');

    expect(ended()).toEqual([]);
    expect(prompts.confirmations, 'nothing ends that the person could be asked about').toEqual([]);
    expect(h.data().panelTerminal.id).toBe('Terminal-1');
  });

  it('asks nothing of one that is gone, as from a menu that was open until then', async () => {
    const { h, prompts, ended } = await withTerminal(true);
    h.tell('terminal', { type: 'terminal.CLOSED', data: { terminalId: 'Terminal-2' } });
    h.tell('terminal', { type: 'terminal.CLOSE', ids: ['Terminal-2'] });
    await settled();
    expect(prompts.confirmations).toEqual([]);
    expect(ended()).toEqual([]);
  });

  it('closes the tabs alone where several are closed at once', async () => {
    const { h, prompts, ended } = await withTerminal(true);
    await h.open('/work/a.ts');
    h.close('Terminal-1', '/work/a.ts');

    expect(h.names()).toEqual([]);
    expect(prompts.confirmations).toEqual([]);
    expect(ended()).toEqual([]);
  });

  it('ends nothing when the terminal ended by itself before the answer', async () => {
    const answer = Promise.withResolvers<boolean>();
    openWindow({ ...fakePrompts(), confirm: () => answer.promise });
    const h = await start();
    await h.openTerminal('Terminal-1');
    h.close('Terminal-1');
    await h.listTerminals('Terminal-2');
    expect(h.names()).toEqual([]);

    answer.resolve(true);
    await settled();

    expect(h.asksOf('CLOSE')).toEqual([]);
  });
});
