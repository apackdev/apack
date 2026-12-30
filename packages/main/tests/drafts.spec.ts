// What was typed in each window, from the moment the window says so until it is saved: whatever ends the app, and whichever
// window asks for it the next time.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openAppWindow } from './app-window.ts';
import { resetElectronStub } from './electron-stub.ts';

const environment = vi.hoisted(() => ({ userDataDir: '' }));
vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => environment }));

const { keepDrafts } = await import('../src/modules/drafts.ts');

const folder = () => path.join(environment.userDataDir, 'apack', 'drafts');
const files = () => (fs.existsSync(folder()) ? fs.readdirSync(folder()) : []);

/** Opens a window that says when it closes, as Electron's does. Without a surface it is the main one */
function open(surface?: string) {
  let close = () => {};
  const window = openAppWindow({ once: (_event: 'closed', heard: () => void) => (close = heard) });
  return {
    ...window,
    read: async () => Object.fromEntries(await window.ask('drafts:read', surface)),
    keep: (name: string, draft: unknown) => window.ask('drafts:keep', name, draft),
    close: () => {
      window.close();
      close();
    },
  };
}

/** Starts the app over what the one before it left */
function start() {
  resetElectronStub();
  keepDrafts();
}

beforeEach(() => {
  environment.userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'drafts-'));
  start();
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(environment.userDataDir, { recursive: true, force: true });
});

it('has what was typed as soon as it is told of it, for the next start and for nobody else to read', async () => {
  const window = open();
  expect(await window.read()).toEqual({});
  const kept = window.keep('message', 'Half a sen');
  // Not a moment later: the app may be gone by then
  start();
  expect(await open().read()).toEqual({ message: 'Half a sen' });
  await kept;
  if (process.platform !== 'win32') expect(files().map((file) => fs.statSync(path.join(folder(), file)).mode & 0o777)).toEqual([0o600]);
});

it('has the last of what was typed under a name, and nothing once that is let go of', async () => {
  const window = open();
  await window.read();
  await window.keep('note', { title: 'One' });
  await window.keep('note', { title: 'Two' });
  await window.keep('a name/with ../what a file may not be called', 1);
  expect(await window.read()).toEqual({ note: { title: 'Two' }, 'a name/with ../what a file may not be called': 1 });
  await window.keep('note', undefined);
  await window.keep('never there', undefined);
  expect(await window.read()).toEqual({ 'a name/with ../what a file may not be called': 1 });
});

it('keeps what is typed in a popout apart while it is open, and has it for the popout when that opens again', async () => {
  const main = open();
  const popout = open('pack/notes');
  await main.read();
  await popout.read();
  await main.keep('note', 'in the main window');
  await popout.keep('note', 'in the popout');
  await popout.keep('other', 'only there');
  expect(await main.read()).toEqual({ note: 'in the main window' });

  popout.close();
  expect(await open('pack/notes').read()).toEqual({ note: 'in the popout', other: 'only there' });
});

it('gives the main window what was typed in popouts that are closed, but for what it has of its own', async () => {
  const main = open();
  const popout = open('pack/notes');
  await main.read();
  await popout.read();
  await main.keep('note', 'in the main window');
  await popout.keep('note', 'in the popout');
  await popout.keep('other', 'only there');

  // No popout opens with the app
  start();
  const again = open();
  expect(await again.read()).toEqual({ note: 'in the main window', other: 'only there' });
  await vi.waitFor(() => expect(files()).toHaveLength(3));
  expect(await open('pack/notes').read(), 'its other half waits for the popout').toEqual({ note: 'in the popout' });
  await again.keep('other', undefined);
  expect(await again.read(), 'and what was given away has gone for good').toEqual({ note: 'in the main window' });
});

it('says in the main window that what was typed in a popout is kept once that is closed, and nothing of an empty one', async () => {
  const main = open();
  const popout = open('pack/notes');
  const empty = open('pack/tasks');
  await main.read();
  await popout.read();
  await empty.read();
  await main.keep('note', 'in the main window');
  await popout.keep('note', 'in the popout');
  empty.close();
  popout.close();
  expect(main.told).toEqual([['drafts:left', 'pack/notes']]);

  const other = open('pack/other');
  await other.read();
  main.close();
  expect(other.told, 'nobody but the main window').toEqual([]);
});

it('has nothing once everything was erased, whatever the windows still hold, until the app starts again', async () => {
  const main = open();
  const popout = open('pack/notes');
  await main.read();
  await popout.read();
  await main.keep('note', 'One');
  await main.ask('drafts:erase');
  await main.keep('note', 'Two');
  await popout.keep('other', 'Three');
  expect(files()).toEqual([]);

  start();
  const again = open();
  expect(await again.read()).toEqual({});
  await again.keep('note', 'Four');
  expect(await again.read()).toEqual({ note: 'Four' });
});

it('says why it kept nothing, and has what was there before', async () => {
  const window = open();
  await window.read();
  await window.keep('note', 'One');
  const [file] = files();
  fs.rmSync(path.join(folder(), file!));
  // A folder where the file has to go, as good as a full disk for whoever writes it
  fs.mkdirSync(path.join(folder(), file!, 'in the way'), { recursive: true });
  await expect(window.keep('note', 'Two')).rejects.toThrow();
  expect(files(), 'and leaves no part of it').toEqual([file]);
});

it('passes over a file that holds no draft, whose text it leaves out of the log, and clears away half of one', async () => {
  const said = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const window = open();
  await window.read();
  await window.keep('note', 'One');
  fs.writeFileSync(path.join(folder(), 'broken.json'), 'my secret plan');
  fs.writeFileSync(path.join(folder(), 'other.json'), '{"of":"something else"}');
  fs.writeFileSync(path.join(folder(), 'cut-off.json.12.ab.tmp'), '{"window":"ma');
  expect(await window.read()).toEqual({ note: 'One' });
  expect(files()).not.toContain('cut-off.json.12.ab.tmp');
  const log = said.mock.calls.flat().join('\n');
  expect(log).toContain('broken.json');
  expect(log).toContain('other.json');
  expect(log).not.toContain('secret');
});
