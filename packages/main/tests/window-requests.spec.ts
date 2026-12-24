// What a page may ask for on behalf of the person using it, driven as a page would: over its channel, from a window of
// the app. That each request acts on the window it came from is the point; what may be opened or copied at all is held
// by the specs of the modules that decide it.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerWindowRequests } from '../src/modules/window-requests.ts';
import { openAppWindow } from './app-window.ts';
import { app, clipboard, dialog, notifications, resetElectronStub, shell } from './electron-stub.ts';

vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => ({ appDir: path.join(folder, 'app') }) }));

/** A window as the requests act on it, with what was done to it */
function openWindow({ visible = true, maximized = false } = {}) {
  const done: unknown[][] = [];
  const act =
    (what: string) =>
    (...how: unknown[]) =>
      void done.push([what, ...how]);
  const opened = openAppWindow({
    isVisible: () => visible,
    isMaximized: () => maximized,
    minimize: act('minimize'),
    maximize: act('maximize'),
    unmaximize: act('unmaximize'),
    close: act('close'),
    setWindowButtonPosition: act('buttons'),
  });
  return { ...opened, done };
}

const platform = process.platform;
const on = (system: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value: system });

let folder: string;
/** A file of the person's */
function file(name: string, text = '') {
  const where = path.join(folder, name);
  fs.writeFileSync(where, text);
  return where;
}

beforeEach(() => {
  resetElectronStub();
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'window-requests-'));
  answerWindowRequests();
});
afterEach(() => {
  on(platform);
  vi.restoreAllMocks();
  fs.rmSync(folder, { recursive: true, force: true });
});

describe('the window’s buttons', () => {
  it('act on the window they are drawn in, whichever other one is open', () => {
    const [first, second] = [openWindow(), openWindow()];
    second.tell('window:minimize');
    second.tell('window:maximize');
    second.tell('window:close');
    expect(second.done).toEqual([['minimize'], ['maximize'], ['close']]);
    expect(first.done).toEqual([]);
  });

  it('put a maximized window back as it was', () => {
    const window = openWindow({ maximized: true });
    window.tell('window:maximize');
    expect(window.done).toEqual([['unmaximize']]);
  });

  it('that macOS draws stay in the middle of the toolbar as the page is zoomed', () => {
    on('darwin');
    const window = openWindow();
    window.tell('zoom:changed', 1);
    window.tell('zoom:changed', 2);
    expect(window.done).toEqual([
      ['buttons', { x: 10, y: 15 }],
      ['buttons', { x: 10, y: 36 }],
    ]);

    on('linux');
    window.tell('zoom:changed', 3);
    expect(window.done, 'no other system draws them').toHaveLength(2);
  });
});

describe('choosing files and folders', () => {
  /** What the person chooses in the dialog, and how it was put to them */
  const choosing = (...filePaths: string[]) =>
    vi.spyOn(dialog, 'showOpenDialog').mockResolvedValue({ canceled: filePaths.length === 0, filePaths });
  const asked = (show: ReturnType<typeof choosing>) => show.mock.calls[0]![1] as { title: string; properties: string[] };

  it('is over the window that asked, from the person’s home folder', async () => {
    const show = choosing('/work');
    openWindow();
    const second = openWindow();
    expect(await second.ask('dialog:select-directory')).toBe('/work');
    expect(show.mock.calls[0]![0]).toBe(second.window);
    expect(asked(show)).toEqual({ title: 'Choose a folder', properties: ['openDirectory'], defaultPath: app.getPath('home') });
  });

  it('answers with one path, or with the list of them when several may be chosen', async () => {
    const show = choosing('/work/a.txt', '/work/b.txt');
    const { ask } = openWindow();
    expect(await ask('dialog:select-path', { type: 'file' })).toBe('/work/a.txt');
    expect(await ask('dialog:select-path', { type: 'file', allowMultiple: true })).toEqual(['/work/a.txt', '/work/b.txt']);
    expect(show.mock.calls.map(([, options]) => (options as { properties: string[] }).properties)).toEqual([
      ['openFile'],
      ['openFile', 'multiSelections'],
    ]);
  });

  it.each([
    ['file', ['openFile'], 'Choose a file'],
    ['directory', ['openDirectory'], 'Choose a folder'],
    ['both', ['openFile', 'openDirectory'], 'Choose a folder'],
  ] as const)('offers what was asked for: %s', async (type, properties, title) => {
    const show = choosing('/work');
    await openWindow().ask('dialog:select-path', { type });
    expect(asked(show)).toMatchObject({ properties, title });
  });

  it('answers with nothing when the person cancels', async () => {
    choosing();
    const { ask } = openWindow();
    expect(await ask('dialog:select-directory')).toBeNull();
    expect(await ask('dialog:select-path', { type: 'file', allowMultiple: true })).toBeNull();
  });

  it('puts no dialog on a screen its window is not on', async () => {
    const show = choosing('/work');
    expect(await openWindow({ visible: false }).ask('dialog:select-directory')).toBeNull();
    expect(show).not.toHaveBeenCalled();
  });
});

describe('reading a chosen file', () => {
  it('answers with its text, or with its bytes in base64', async () => {
    const notes = file('notes.md', 'naïve');
    const { ask } = openWindow();
    expect(await ask('file:read', notes)).toBe('naïve');
    expect(await ask('file:read-base64', notes)).toBe(Buffer.from('naïve').toString('base64'));
    await expect(ask('file:read', path.join(folder, 'missing.md'))).rejects.toThrow('ENOENT');
  });
});

describe('what the system does for a page', () => {
  it('asks about a terminal’s link over the window it was clicked in', async () => {
    const question = vi.spyOn(dialog, 'showMessageBox').mockResolvedValue({ response: 0, checkboxChecked: false });
    openWindow();
    const second = openWindow();
    expect(await second.ask('shell:open-terminal-link', 'zoom://meeting/1')).toBe(false);
    expect(question.mock.calls[0]![0]).toBe(second.window);
    expect(shell.opened).toEqual([]);
  });

  it('goes through the module that decides whether it may be', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ask } = openWindow();

    const [notes, program] = [file('notes.md'), file('install.command')];
    await ask('shell:open-external', 'https://example.com/');
    await ask('shell:open-external', 'file:///etc/passwd');
    await ask('shell:open-path', notes);
    await ask('shell:open-path', program);
    expect(shell.opened).toEqual(['https://example.com/', notes]);

    expect(await ask('shell:trash-item', notes)).toBe(true);
    expect(await ask('shell:trash-item', 'notes.md')).toBe(false);
    expect(shell.trashed).toEqual([notes]);

    expect(await ask('clipboard:write-text', 'copied by a program')).toBe(true);
    expect(await ask('clipboard:write-text', 42 as never)).toBe(false);
    expect(clipboard.written).toEqual(['copied by a program']);
  });

  it('shows one bell once, though every window that heard it asks', async () => {
    const [first, second] = [openWindow(), openWindow()];
    expect(await first.ask('notify:show', 'Terminal', 'Rang the bell', 't-1#1')).toBe(true);
    expect(await second.ask('notify:show', 'Terminal', 'Rang the bell', 't-1#1')).toBe(false);
    expect(notifications.shown).toEqual([{ title: 'Terminal', body: 'Rang the bell' }]);
  });
});
