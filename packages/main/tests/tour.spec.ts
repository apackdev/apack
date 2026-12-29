// The tour as the app has it that offers it: another process over a folder that goes with it, whichever of the two ends
// first. The process is a real one, which plays what the app would do that it stands for.
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { App, BrowserWindow } from 'electron';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settles } from '@apackdev/sdk/testing';

vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => ({ urlScheme: 'apack' }) }));
const progress = vi.hoisted(() => ({ isStuck: false }));
vi.mock('@apackdev/sdk/progress', async (original) => {
  const actual = await original<typeof import('@apackdev/sdk/progress')>();
  return {
    ...actual,
    answerWhileWorking: (...args: Parameters<typeof actual.answerWhileWorking>) =>
      progress.isStuck ? Promise.reject(new Error('The tour did nothing')) : actual.answerWhileWorking(...args),
  };
});

import { offerTour, runAsTour } from '../src/modules/tour.ts';
import { openAppWindow } from './app-window.ts';
import { resetElectronStub } from './electron-stub.ts';

/** What the tour does once it is started, after it has written down what it was started with */
const STARTS = `
  const fs = require('node:fs');
  const folder = process.env.APACK_USER_DATA_DIR;
  const note = (name, text = '') => fs.writeFileSync(folder + '/' + name, text);
  note('started', JSON.stringify([process.env.APACK_TOUR, process.argv.slice(1)]));
`;
const QUITS_WITH_THE_APP = `process.on('disconnect', () => process.exit());`;
const IS_HERE = `process.send('here');`;

const argv = process.argv;
let temp: string;
let app: EventEmitter & { getPath: () => string; quit: ReturnType<typeof vi.fn>; exit: ReturnType<typeof vi.fn>; focus: () => void };
let openMainWindow: ReturnType<typeof vi.fn<() => Promise<BrowserWindow>>>;
let window: ReturnType<typeof openAppWindow>;

beforeEach(() => {
  resetElectronStub();
  progress.isStuck = false;
  temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tours-')));
  app = Object.assign(new EventEmitter(), { getPath: () => temp, quit: vi.fn(), exit: vi.fn(), focus: () => {} });
  openMainWindow = vi.fn(async () => ({}) as BrowserWindow);
  window = openAppWindow();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  // None is left running, whatever a test expected of it
  app.emit('before-quit', { preventDefault: () => {} });
  await settles(() => expect(tours()).toEqual([]));
  process.argv = argv;
  vi.restoreAllMocks();
  fs.rmSync(temp, { recursive: true, force: true });
});

const tours = () => fs.readdirSync(temp);
const inTour = (name: string) => path.join(temp, tours()[0]!, name);
const quit = () => {
  const event = { preventDefault: vi.fn() };
  app.emit('before-quit', event);
  return event;
};

/** An app that offers a tour which does what `script` says */
function offer(...script: string[]) {
  process.argv = [process.execPath, '-e', [STARTS, ...script].join('\n'), 'apack://install?pack=x'];
  offerTour(app as unknown as App, openMainWindow);
}

it('is one app beside this one for everyone who asks, over a folder of its own', async () => {
  offer(QUITS_WITH_THE_APP, IS_HERE, `process.on('message', (said) => note(said));`);

  await Promise.all([window.ask('tour:open'), window.ask('tour:open')]);

  expect(tours()).toEqual([expect.stringMatching(/^apack-tour-/)]);
  // The link that launched this app was for this one
  expect(JSON.parse(fs.readFileSync(inTour('started'), 'utf8'))).toEqual(['1', []]);
  // Whoever asked second is shown the one there is
  await settles(() => expect(fs.existsSync(inTour('come'))).toBe(true));
  expect(openMainWindow).not.toHaveBeenCalled();
});

it('leaves nothing behind once the person has closed it, and brings them back to the app', async () => {
  offer(QUITS_WITH_THE_APP, IS_HERE, `process.on('message', () => process.exit());`);
  await window.ask('tour:open');
  expect(tours()).toHaveLength(1);

  void window.ask('tour:open');

  await settles(() => expect(openMainWindow).toHaveBeenCalledOnce());
  expect(tours()).toEqual([]);
  await window.ask('tour:open');
  expect(tours()).toHaveLength(1);
});

it('gives way to another one when it is asked for in there', async () => {
  offer(QUITS_WITH_THE_APP, IS_HERE, `process.on('message', () => process.send('again'));`);
  await window.ask('tour:open');
  const [first] = tours();

  void window.ask('tour:open');

  await settles(() => {
    expect(tours()).toHaveLength(1);
    expect(tours()).not.toEqual([first]);
  });
  expect(openMainWindow).not.toHaveBeenCalled();
});

it('is not waited for by whoever asked, once the app quits before it is there', async () => {
  offer(QUITS_WITH_THE_APP);
  const asked = window.ask('tour:open');

  quit();

  await expect(asked).resolves.toBeUndefined();
  await settles(() => expect(app.quit).toHaveBeenCalledOnce());
  expect(console.error, 'that it is not there is nothing to report').not.toHaveBeenCalled();
});

it('ends before the app does', async () => {
  offer(QUITS_WITH_THE_APP, IS_HERE);
  await window.ask('tour:open');

  expect(quit().preventDefault).toHaveBeenCalledOnce();
  expect(app.quit).not.toHaveBeenCalled();
  await settles(() => expect(app.quit).toHaveBeenCalledOnce());

  expect(tours()).toEqual([]);
  expect(openMainWindow).not.toHaveBeenCalled();
  expect(quit().preventDefault, 'nothing holds the app any more').not.toHaveBeenCalled();
});

it('is ended when it does nothing about having to', async () => {
  progress.isStuck = true;
  offer(IS_HERE, `process.on('disconnect', () => {}); setInterval(() => {}, 1000);`);
  await window.ask('tour:open');

  quit();

  await settles(() => expect(app.quit).toHaveBeenCalledOnce());
  expect(tours()).toEqual([]);
});

it.each([
  ['ends before it is there', () => offer(`console.error('No screen'); process.exit(3);`), /it ended with 3\nNo screen$/],
  [
    "can't be started at all",
    () => {
      offer();
      vi.spyOn(process, 'execPath', 'get').mockReturnValue(path.join(temp, 'gone'));
    },
    /ENOENT/,
  ],
])('is refused where it %s, and the log says why', async (_what, offerIt, why) => {
  offerIt();

  await expect(window.ask('tour:open')).rejects.toThrow("The tour didn't start");

  await settles(() => expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toMatch(why));
  await settles(() => expect(tours()).toEqual([]));
});

it('says from the other side when it is there and when it is asked for again, comes when it is called, and ends with the app', async () => {
  const opener = Object.assign(new EventEmitter(), { send: vi.fn() });
  const itsWindow = Promise.withResolvers<BrowserWindow>();
  openMainWindow.mockReturnValueOnce(itsWindow.promise);

  const running = runAsTour(app as unknown as App, openMainWindow, opener as never);
  expect(opener.send).not.toHaveBeenCalled();
  itsWindow.resolve({} as BrowserWindow);
  await running;
  expect(opener.send.mock.calls).toEqual([['here', expect.any(Function)]]);

  opener.emit('message', 'come');
  expect(openMainWindow).toHaveBeenCalledTimes(2);

  await window.ask('tour:open');
  expect(opener.send).toHaveBeenLastCalledWith('again', expect.any(Function));

  expect(app.quit).not.toHaveBeenCalled();
  opener.emit('disconnect');
  expect(app.quit).toHaveBeenCalledOnce();
});

/** The other end of a channel as Node has it, to an app that goes once this end is let go of */
function openChannel() {
  const opener = spawn(process.execPath, ['-e', QUITS_WITH_THE_APP], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  return { opener, goes: () => (opener.disconnect(), once(opener, 'exit')) };
}

it('ends at once where the app it was opened from went before it was up', async () => {
  const { opener, goes } = openChannel();
  await goes();

  await runAsTour(app as unknown as App, openMainWindow, opener as never);

  expect(app.exit).toHaveBeenCalledOnce();
  expect(openMainWindow).not.toHaveBeenCalled();
});

it('ends without a word where the app goes while its window opens', async () => {
  const { opener, goes } = openChannel();
  const failed = vi.fn();
  opener.on('error', failed);
  openMainWindow.mockImplementationOnce(async () => {
    await goes();
    return {} as BrowserWindow;
  });

  await runAsTour(app as unknown as App, openMainWindow, opener as never);
  await new Promise((resolve) => setImmediate(resolve));

  expect(app.quit).toHaveBeenCalledOnce();
  expect(failed).not.toHaveBeenCalled();
});
