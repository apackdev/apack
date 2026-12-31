// An app that has just quit and waits for its helper to go, as Chromium does. `app-end.spec.ts` starts it as a process of its
// own: `node quitting-app.ts <waits | works>` says what the helper does meanwhile.
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import type { App } from 'electron';
import { endSoonAfterQuit } from '../src/modules/app-end.ts';

const HELPERS = {
  // For longer than the spec goes on, but not for good
  waits: 'setTimeout(() => {}, 300_000);',
  // While it is looked at several times
  works: 'for (const from = performance.now(); performance.now() - from < 4000; );',
};
const helper = spawn(process.execPath, ['-e', HELPERS[process.argv[2] as keyof typeof HELPERS]], { stdio: 'inherit' });
helper.once('exit', () => process.exit(0));

const app = Object.assign(new EventEmitter(), { getAppMetrics: () => [{ pid: process.pid }, { pid: helper.pid }] });
endSoonAfterQuit(app as unknown as App);
app.emit('quit');
