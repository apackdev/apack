// The data of the backend's and the windows' machines is plain, in the code system's every child and grandchild too:
// what cannot be kept as JSON is no part of a state. And the fetch a merge on GitHub leads to is ended when the pull
// requests stop or move to another folder.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { system, type System } from '@apackdev/state';
import { manualClock } from '@apackdev/state/testing';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { mockService, resetTestData } from '@apackdev/testing/harness';
import { services } from '#generated/services.ts';
import browserState from '#features/browser/fe/state.ts';
import flowsState from '#features/flows/fe/state.ts';
import { explorerState } from '#features/code/fe/features/explorer/state.ts';
import databaseState from '#features/database/fe/state.ts';
import codeState from '#features/code/fe/state.ts';
import codeSystem from '#features/code/be/system.ts';
import { pullRequestSystem } from '#features/code/be/features/pull-request.ts';
import { createGitHubSignIn } from '#features/code/be/services/github.ts';
import { holdRepository } from '#features/sourceControl/be/repositories.ts';
import sourceControlSystem from '#features/sourceControl/be/system.ts';
import { startInstrumentedSystem } from '../../../_support/instrumented-system.ts';
import { startGitHubApiStandIn } from './_support/github-api-stand-in.ts';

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
  resetTestData();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('state snapshot plain-data purity', () => {
  it('keeps codeSystem and every child/grandchild snapshot free of Set, Map, functions, and class instances', async () => {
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

    const childSlots = ['repositoryOwner', 'explorer', 'search', 'pr', 'github', 'codeActions', 'codePrompts'] as const;

    let inspected = 0;
    for (const slot of childSlots) {
      const childHandle = sys.child(codeHandle, slot);
      const childSnap = sys.read(childHandle);
      expect(childSnap, `code.${slot} snapshot`).toBeDefined();
      assertPlainData(childSnap!.data, `code.${slot}.data`);
      expect(() => JSON.stringify(childSnap!.data)).not.toThrow();
      inspected++;
    }

    // Also inspect the grandchild (`explorer.fileWatcher`)
    const explorerHandle = sys.child(codeHandle, 'explorer');
    const fileWatcherSnap = sys.read(sys.child(explorerHandle, 'fileWatcher'));
    expect(fileWatcherSnap, 'code.explorer.fileWatcher snapshot').toBeDefined();
    assertPlainData(fileWatcherSnap!.data, 'code.explorer.fileWatcher.data');
    expect(() => JSON.stringify(fileWatcherSnap!.data)).not.toThrow();
    inspected++;

    expect(inspected).toBe(8);

    const sourceControlHandle = sys.start('default-setup/sourceControl', sourceControlSystem);
    sys.send(sourceControlHandle, { type: 'FOLDER_SHOWN', directory: dir });
    const sourceControlSnap = sys.read(sourceControlHandle);
    expect(sourceControlSnap!.data).toMatchObject({ directory: dir });
    assertPlainData(sourceControlSnap!.data, 'sourceControl.data');
    expect(() => JSON.stringify(sourceControlSnap!.data)).not.toThrow();
  });

  it('keeps refactored FE state machine snapshots free of Set, Map, functions, and class instances after populating data', () => {
    localStorage.clear();
    try {
      localStorage.setItem(
        'default-setup/code:open-tabs',
        JSON.stringify({
          tabs: [{ path: '/src/a.ts', type: 'file', order: 0, isPinned: true, groupId: 'g-1' }],
          activeFilePath: '/src/a.ts',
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

      const flowsHandle = sys.start('default-setup/flows', flowsState);
      const browserHandle = sys.start('default-setup/browser', browserState);
      const explorerHandle = sys.start('default-setup/code/explorer', explorerState);
      const databaseHandle = sys.start('default-setup/database', databaseState);
      const codeHandle = sys.start('default-setup/code', codeState);

      // Populate previously-mutable Set/Map/class fields via real transitions
      sys.send(explorerHandle, { type: 'explorer.EXPAND_DIRECTORY', path: '/tmp/dir' });
      sys.send(databaseHandle, { type: 'VIEW_MODE.TOGGLE' });
      sys.send(databaseHandle, { type: 'RUNS.EXPAND_NODE', nodeId: 'node-1' });
      sys.send(browserHandle, {
        type: 'IPC.TAB_CREATED',
        tab: {
          id: 1,
          url: 'https://example.com',
          title: 'Example',
          favicon: '',
          isLoading: false,
          canGoBack: false,
          canGoForward: false,
          isMuted: false,
        },
      });
      sys.send(browserHandle, {
        type: 'IPC.TAB_UPDATED',
        tabId: 1,
        changes: { url: 'https://example.com/docs', title: 'Docs' },
      });

      const explorerSnap = sys.read(explorerHandle)!;
      expect(explorerSnap.data.expandedDirs['/tmp/dir']).toBe(true);
      expect(explorerSnap.data.loadingDirs['/tmp/dir']).toBe(true);

      const databaseSnap = sys.read(databaseHandle)!;
      expect(databaseSnap.data.viewMode).toBe('runs');
      expect(databaseSnap.data.expandedNodes['node-1']).toBe(true);

      const browserSnap = sys.read(browserHandle)!;
      expect(browserSnap.data.history?.length).toBeGreaterThan(0);

      const codeSnap = sys.read(codeHandle)!;
      expect(codeSnap.data.pendingPersistedMetadata?.['/src/a.ts']).toMatchObject({ isPinned: true, groupId: 'g-1' });

      const allSnapshots = [
        ['flows', sys.read(flowsHandle)],
        ['browser', browserSnap],
        ['explorer', explorerSnap],
        ['database', databaseSnap],
        ['code', codeSnap],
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

  /** A checkout of `octo/repo` on GitHub, held open as the code system holds the folder's, whose fetch is `fetch` */
  function checkoutHeld(directory: string, fetch: () => Promise<void>) {
    const { repository, release } = holdRepository(directory);
    const origin = { name: 'origin', url: 'https://github.com/octo/repo.git' };
    Object.assign(repository, {
      fetch,
      readRemotes: async () => [origin],
      readRemote: async () => origin,
      readCurrentBranch: async () => 'feature/test',
      refsModel: async () => ({ branches: [], tags: [] }),
    });
    return release;
  }

  it('ends the fetch behind a merge when it is stopped, which announces nothing', async () => {
    let resolveFetch!: () => void;
    const fetch = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const api = await startGitHubApiStandIn({
      rest: {
        'PUT /repos/octo/repo/pulls/42/merge': async () => ({ body: { merged: true } }),
      },
    });
    mockService('github', createGitHubSignIn({ endpoints: { web: 'https://github.com', api: api.endpoints.api }, clientId: 'client-1' }));
    services.secrets.own.set('github', JSON.stringify({ token: 'gho_test', scopes: ['repo'], account: { login: 'octocat' } }));
    const release = checkoutHeld('/repo', fetch);
    const pr = startInstrumentedSystem('default-setup/code/pr', pullRequestSystem, { directory: '/repo', githubRuntime: null });

    try {
      assertPlainData(pr.sys.read(pr.handle)!.data, 'pr.data');

      expect(await pr.ask('pr.MERGE_PR', { number: 42 })).toEqual({ ok: true, value: { number: 42 } });
      await expect.poll(() => fetch.mock.calls.length).toBe(1);

      // Stopped while the fetch is under way: that it ends then is nobody's news
      pr.stop();
      resolveFetch();
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(pr.broadcasts).toEqual([]);
    } finally {
      await release();
      await api.close();
    }
  });

  it('ends the fetch behind a merge, and starts none, once another folder is shown', async () => {
    let markMergeEntered!: () => void;
    const mergeEntered = new Promise<void>((resolve) => {
      markMergeEntered = resolve;
    });
    let releaseMerge!: () => void;
    const mergeGate = new Promise<void>((resolve) => {
      releaseMerge = resolve;
    });
    let resolveInFlightFetch!: () => void;
    const fetchA = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveInFlightFetch = resolve;
        }),
    );
    const fetchB = vi.fn(async () => {});
    const fetchC = vi.fn(async () => {});
    const api = await startGitHubApiStandIn({
      rest: {
        'PUT /repos/octo/repo/pulls/98/merge': async () => ({ body: { merged: true } }),
        'PUT /repos/octo/repo/pulls/99/merge': async () => {
          markMergeEntered();
          await mergeGate;
          return { body: { merged: true } };
        },
      },
    });
    mockService('github', createGitHubSignIn({ endpoints: { web: 'https://github.com', api: api.endpoints.api }, clientId: 'client-1' }));
    services.secrets.own.set('github', JSON.stringify({ token: 'gho_test', scopes: ['repo'], account: { login: 'octocat' } }));
    const releases = [checkoutHeld('/repo-a', fetchA), checkoutHeld('/repo-b', fetchB), checkoutHeld('/repo-c', fetchC)];
    const pr = startInstrumentedSystem('default-setup/code/pr', pullRequestSystem, { directory: '/repo-a', githubRuntime: null });

    try {
      // The first folder's fetch is under way when the second is shown
      expect(await pr.ask('pr.MERGE_PR', { number: 98 })).toEqual({ ok: true, value: { number: 98 } });
      await expect.poll(() => fetchA.mock.calls.length).toBe(1);
      pr.sys.send(pr.handle, { type: 'pr.UPDATE_BASE_DIRECTORY', directory: '/repo-b' });
      resolveInFlightFetch();
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(pr.broadcasts).toEqual([]);

      // The second folder's merge is under way at GitHub when the third is shown
      const mergePromise = pr.ask('pr.MERGE_PR', { number: 99 });
      await mergeEntered;
      pr.sys.send(pr.handle, { type: 'pr.UPDATE_BASE_DIRECTORY', directory: '/repo-c' });

      releaseMerge();
      expect(await mergePromise).toEqual({ ok: true, value: { number: 99 } });
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(fetchB).not.toHaveBeenCalled();
      expect(fetchC).not.toHaveBeenCalled();
      expect(pr.broadcasts).toEqual([]);
    } finally {
      pr.stop();
      for (const release of releases) await release();
      await api.close();
    }
  });
});
