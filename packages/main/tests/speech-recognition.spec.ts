// Dictation, from the windows' side: what each is told, and that nothing records for a window that isn't there. The
// helper is a real process that speaks the real one's lines, and like macOS's gives its words after saying it stopped.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSpeechRecognition } from '../src/modules/speech-recognition/index.ts';
import { openAppWindow } from './app-window.ts';
import { app, resetElectronStub } from './electron-stub.ts';

/** It asks for the microphone as it starts: `answer`, beside it, is what the person says */
const HELPER = `#!${process.execPath}
const fs = require('node:fs');
const say = (event) => process.stdout.write(JSON.stringify(event) + '\\n');
const asking = setInterval(() => {
  if (!fs.existsSync('answer')) return;
  clearInterval(asking);
  if (fs.readFileSync('answer', 'utf8') === 'yes') return say({ event: 'ready' });
  say({ event: 'error', code: 'not_authorized', message: 'Microphone permission denied' });
  process.exitCode = 1;
  process.stdin.destroy();
}, 5);
let lang;
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const asked = JSON.parse(line);
  if (asked.command === 'start') {
    lang = asked.lang;
    say({ event: 'started' });
    if (lang === 'crash') process.exit(3);
  } else {
    say({ event: 'stopped' });
    setTimeout(() => say({ event: 'final', text: 'said in ' + lang }), 20);
  }
}).on('close', () => clearInterval(asking));
`;

const platform = process.platform;
let folder: string;
/** Settles as the next helper exits */
let exit: () => Promise<void>;

function answer(says: 'yes' | 'no') {
  fs.writeFileSync(path.join(folder, 'native/speech/macos/answer'), says);
}

/** Every window a case opened, which it leaves closed */
const windows: ReturnType<typeof openAppWindow>[] = [];
function openWindow() {
  const window = openAppWindow();
  windows.push(window);
  return window;
}

const event = (what: object) => ['speech:event', what];
const READY = event({ event: 'ready' });
const STARTED = event({ event: 'started' });
const STOPPED = event({ event: 'stopped' });
const heard = (text: string) => event({ event: 'final', text });

beforeEach(() => {
  resetElectronStub();
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-'));
  const home = path.join(folder, 'native/speech/macos');
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, 'SpeechHelper'), HELPER, { mode: 0o755 });
  vi.spyOn(app, 'getAppPath').mockReturnValue(folder);
  Object.defineProperty(process, 'platform', { value: 'darwin' });

  let exited = () => {};
  exit = () => new Promise<void>((resolve) => (exited = resolve));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation((line) => {
    if (String(line).startsWith('[SpeechHelper] Exited')) exited();
  });
  createSpeechRecognition().enable({} as never);
});
afterEach(() => {
  for (const window of windows.splice(0)) window.close();
  Object.defineProperty(process, 'platform', { value: platform });
  vi.restoreAllMocks();
  fs.rmSync(folder, { recursive: true, force: true });
});

describe.skipIf(platform === 'win32')('dictation', () => {
  it('reaches the window that dictates, its last words included, and no other', async () => {
    answer('yes');
    const [first, second] = [openWindow(), openWindow()];

    await first.ask('speech:start', 'en-US');
    await first.hears(2);
    await second.ask('speech:start', 'de-DE');
    // The first is stopped by the second's start, and what was said into it is still its own
    await first.hears(4);
    await second.hears(2);
    await second.ask('speech:stop');
    await second.hears(4);

    expect(first.told).toEqual([READY, STARTED, STOPPED, heard('said in en-US')]);
    expect(second.told).toEqual([READY, STARTED, STOPPED, heard('said in de-DE')]);
  });

  it('is stopped by the window that dictates, and by no other', async () => {
    answer('yes');
    const [first, second] = [openWindow(), openWindow()];
    await first.ask('speech:start', 'en-US');
    await first.hears(2);

    await second.ask('speech:stop');
    // Asked for again, it would say that it stopped first if the other window had stopped it
    await first.ask('speech:start', 'en-US');
    await first.hears(3);

    expect(first.told).toEqual([READY, STARTED, STARTED]);
    expect(second.told).toEqual([]);
  });

  it('is not begun when the window stops while the person is still asked for the microphone', async () => {
    const window = openWindow();
    const started = window.ask('speech:start', 'en-US');
    await window.ask('speech:stop');
    expect(window.told).toEqual([STOPPED]);

    answer('yes');
    await started;
    await window.ask('speech:start', 'de-DE');
    await window.ask('speech:stop');
    await window.hears(5);
    expect(window.told).toEqual([STOPPED, READY, STARTED, STOPPED, heard('said in de-DE')]);
  });

  it('says once why it can’t be, and is tried afresh the next time', async () => {
    answer('no');
    const window = openWindow();
    await window.ask('speech:start', 'en-US');
    expect(window.told).toEqual([event({ event: 'error', code: 'spawn_failed', message: 'Microphone permission denied' })]);

    answer('yes');
    await window.ask('speech:start', 'en-US');
    await window.hears(3);
    expect(window.told.slice(1)).toEqual([READY, STARTED]);
  });

  it('is over for the window when the helper dies in the middle of it', async () => {
    answer('yes');
    const window = openWindow();
    await window.ask('speech:start', 'crash');
    await window.hears(3);
    expect(window.told).toEqual([READY, STARTED, STOPPED]);
  });

  it.each<[string, (window: ReturnType<typeof openAppWindow>) => void]>([
    ['its page is left for another', ({ page }) => void page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })],
    ['its page dies', ({ page }) => void page.emit('render-process-gone')],
    ['its window is closed', ({ close }) => close()],
  ])('ends, and lets go of the microphone, when %s', async (_how, leave) => {
    answer('yes');
    const window = openWindow();
    await window.ask('speech:start', 'en-US');
    await window.hears(2);

    const letGo = exit();
    leave(window);
    await letGo;
    expect(window.told, 'a page that has gone was told something').toEqual([READY, STARTED]);
  });

  it('goes on while the page moves within itself, or a frame in it goes elsewhere', async () => {
    answer('yes');
    const window = openWindow();
    await window.ask('speech:start', 'en-US');
    await window.hears(2);
    window.page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
    window.page.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false });
    await window.ask('speech:stop');
    await window.hears(4);
    expect(window.told.slice(2)).toEqual([STOPPED, heard('said in en-US')]);
  });
});

it('is not offered where the system has no helper', async () => {
  const window = openWindow();
  expect(await window.ask('speech:is-available')).toEqual({ available: true });

  fs.rmSync(path.join(folder, 'native'), { recursive: true });
  expect(await window.ask('speech:is-available')).toEqual({ available: false });
  await window.ask('speech:start');
  expect(window.told).toEqual([event({ event: 'error', code: 'spawn_failed', message: 'There is no speech helper for this system' })]);
});
