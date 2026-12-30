// The data of the backend's and the windows' machines is plain: what cannot be kept as JSON is no part of a state.
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { system, type System } from '@apackdev/state';
import { manualClock } from '@apackdev/state/testing';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { resetTestData } from '@apackdev/tools/testing/harness';
import browserState from '#features/browser/fe/state.ts';
import { explorerState } from '#features/code/fe/features/explorer/state.ts';
import codeState from '#features/code/fe/state.ts';
import codeSystem from '#features/code/be/system.ts';
import sourceControlSystem from '#features/sourceControl/be/system.ts';

function assertPlainData(value: unknown, trail = 'root'): void {
  if (value === null || value === undefined) return;
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') return;
  if (t === 'function' || t === 'symbol') {
    throw new Error(`Non-plain ${t} found at ${trail}`);
  }
  if (value instanceof Set || value instanceof Map || value instanceof WeakSet || value instanceof WeakMap) {
    throw new Error(`Non-plain collection ${value.constructor.name} found at ${trail}`);
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertPlainData(item, `${trail}[${index}]`));
    return;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error(`Non-plain class instance (${proto?.constructor?.name ?? 'unknown'}) found at ${trail}`);
  }
  for (const [k, v] of Object.entries(value)) {
    assertPlainData(v, `${trail}.${k}`);
  }
}

const dirs: string[] = [];
const systems: System[] = [];

afterEach(() => {
  for (const sys of systems.splice(0)) sys.stop();
  stopFeTestRuntime();
  resetTestData();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('state snapshot plain-data purity', () => {
  it('keeps the snapshots of the code and source control systems free of Set, Map, functions, and class instances', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-purity-'));
    dirs.push(dir);
    await execFileWhileWorking('git', ['init', '--quiet', dir]);

    const sys = system({ side: 'backend', clock: manualClock() });
    systems.push(sys);
    sys.attach({
      tell: () => {},
      ask: (_to, _name, _args, _progress, done) => {
        done({ ok: false, failure: { kind: 'unavailable', message: 'unused' } });
        return () => {};
      },
      follow: () => ({ stop: () => {} }),
    });

    const codeHandle = sys.start('default-setup/code', codeSystem);
    sys.send(codeHandle, { type: 'SET_BASE_DIRECTORY', path: dir });

    const codeSnap = sys.read(codeHandle);
    expect(codeSnap).toBeDefined();
    expect(codeSnap!.data.baseDirectory).toBe(dir);
    assertPlainData(codeSnap!.data, 'code.data');
    expect(() => JSON.stringify(codeSnap!.data)).not.toThrow();

    const sourceControlHandle = sys.start('default-setup/sourceControl', sourceControlSystem);
    sys.send(sourceControlHandle, { type: 'FOLDER_SHOWN', directory: dir });
    const sourceControlSnap = sys.read(sourceControlHandle);
    expect(sourceControlSnap!.data).toMatchObject({ directory: dir });
    assertPlainData(sourceControlSnap!.data, 'sourceControl.data');
    expect(() => JSON.stringify(sourceControlSnap!.data)).not.toThrow();
  });

  it('keeps refactored FE state machine snapshots free of Set, Map, functions, and class instances after populating data', async () => {
    localStorage.clear();
    startFeTestRuntime();
    try {
      localStorage.setItem(
        'default-setup/code:open-tabs',
        JSON.stringify({
          tabs: [{ id: 'file:1', kind: 'file', path: '/src/a.ts', name: 'a.ts', isPinned: true, group: 'g-1' }],
          groups: [{ id: 'g-1', name: 'Group', color: 'blue', isPinned: true }],
          active: 'file:1',
        }),
      );

      const sys = system({ side: 'window', clock: manualClock() });
      systems.push(sys);
      sys.attach({
        tell: () => {},
        ask: (_to, _name, _args, _progress, done) => {
          done({ ok: false, failure: { kind: 'unavailable', message: 'unused' } });
          return () => {};
        },
        follow: () => ({ stop: () => {} }),
      });

      const browserHandle = sys.start('default-setup/browser', browserState);
      const explorerHandle = sys.start('default-setup/code/explorer', explorerState);
      const codeHandle = sys.start('default-setup/code', codeState);
      sys.send(codeHandle, { type: 'SURFACE_STARTED', ownsAppLayout: true });

      // By real events, so that what each holds by name or as a list has something in it
      sys.send(explorerHandle, { type: 'explorer.SET_OPEN_FOLDERS', folders: ['/tmp/dir'] });
      sys.send(browserHandle, { type: 'SELECT', id: 'BrowserTab-1' });
      sys.send(browserHandle, { type: 'GO', url: 'https://example.com/docs', isTyped: true });

      // The refusal of what the explorer reads comes on the next turn
      await new Promise(setImmediate);
      const explorerSnap = sys.read(explorerHandle)!;
      expect(explorerSnap.data).toMatchObject({ openFolders: ['/tmp/dir'], listings: { '/tmp/dir': { problem: 'unused' } } });

      const browserSnap = sys.read(browserHandle)!;
      expect(browserSnap.data.going?.url).toBe('https://example.com/docs');

      const codeSnap = sys.read(codeHandle)!;
      expect(codeSnap.data.tabs.tabs).toMatchObject([{ path: '/src/a.ts', isPinned: true, group: 'g-1' }]);

      const allSnapshots = [
        ['browser', browserSnap],
        ['explorer', explorerSnap],
        ['code', codeSnap],
        ['a file in a tab', sys.read(sys.child(codeHandle, 'file', 'file:1'))],
      ] as const;

      for (const [name, snap] of allSnapshots) {
        expect(snap, `${name} snapshot`).toBeDefined();
        assertPlainData(snap!.data, `${name}.data`);
        expect(() => JSON.stringify(snap!.data)).not.toThrow();
      }
    } finally {
      localStorage.clear();
    }
  });
});
