// What the API can't see of the machine and main tells it: whether it sleeps, and which theme it is set to.
import { EventEmitter } from 'node:events';
import type { App } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiServer } from '../src/modules/api-server/ApiServer.ts';
import { ProcessManager, type ManagedProcess } from '../src/modules/api-server/process-manager.ts';
import { nativeTheme, powerMonitor, resetElectronStub } from './electron-stub.ts';

vi.mock('../src/modules/api-server/logger.ts', () => ({
  logInfo: vi.fn(),
  logError: vi.fn(),
  logWarn: vi.fn(),
  logPaths: vi.fn(),
  logStartupBanner: vi.fn(),
}));

function fakeProcess(): { child: ManagedProcess; messages: unknown[] } {
  const emitter = new EventEmitter();
  const messages: unknown[] = [];
  const child = Object.assign(emitter, {
    pid: 1234,
    stdout: null,
    stderr: null,
    postMessage(message: unknown) {
      messages.push(message);
    },
    kill() {
      return true;
    },
  }) as ManagedProcess;
  return { child, messages };
}

beforeEach(resetElectronStub);

describe('ProcessManager forwarding what the machine is at', () => {
  it.each([
    ['power', 'suspended', 'active'],
    ['theme', 'light', 'dark'],
  ] as const)(
    'forwards changes of the %s, deduplicates repeats, and tells a restarted process what it would not assume',
    (type, other, assumed) => {
      const manager = new ProcessManager();
      const first = fakeProcess();
      manager.setProcess(first.child);
      expect(first.messages, 'what a process takes to be so anyway').toEqual([]);

      manager.setMachineState(type, other);
      manager.setMachineState(type, other); // duplicate ignored
      expect(first.messages).toEqual([{ type, state: other }]);

      // A restarted API process receives the current state immediately
      const second = fakeProcess();
      manager.setProcess(second.child);
      expect(second.messages).toEqual([{ type, state: other }]);

      manager.setMachineState(type, assumed);
      manager.setMachineState(type, assumed); // duplicate ignored
      expect(second.messages).toEqual([
        { type, state: other },
        { type, state: assumed },
      ]);
    },
  );

  it('keeps a change that comes while no process runs for the next one', () => {
    const manager = new ProcessManager();
    const first = fakeProcess();
    manager.setProcess(first.child);
    first.child.emit('exit', 1);
    manager.setMachineState('theme', 'light');
    expect(first.messages, 'sent to a process that is gone').toEqual([]);

    const second = fakeProcess();
    manager.setProcess(second.child);
    expect(second.messages).toEqual([{ type: 'theme', state: 'light' }]);
  });
});

it('the API is told the theme of the machine as it starts and whenever that changes, and when the machine sleeps', () => {
  const { child, messages } = fakeProcess();
  const api = new ApiServer();
  const inside = api as unknown as { processManager: ProcessManager; launchApiServer(): void };
  inside.launchApiServer = () => inside.processManager.setProcess(child);
  nativeTheme.shouldUseDarkColors = false;

  api.start({ isPackaged: false, on() {} } as unknown as App);
  expect(messages).toEqual([{ type: 'theme', state: 'light' }]);

  nativeTheme.shouldUseDarkColors = true;
  nativeTheme.emit('updated');
  // The contrast changed, which is told as the theme is
  nativeTheme.emit('updated');
  powerMonitor.emit('suspend');
  powerMonitor.emit('resume');
  expect(messages.slice(1)).toEqual([
    { type: 'theme', state: 'dark' },
    { type: 'power', state: 'suspended' },
    { type: 'power', state: 'active' },
  ]);
});
