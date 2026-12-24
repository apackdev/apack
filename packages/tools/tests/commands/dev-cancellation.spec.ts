import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settles } from '@apackdev/sdk/testing/waiting';

const state = vi.hoisted(() => ({
  root: '',
  /** What the session is held in: its first build, its dev server starting, or nothing */
  held: undefined as 'build' | 'server' | undefined,
  signal: undefined as AbortSignal | undefined,
  finish: () => {},
  fail: (_error: Error) => {},
  install: { status: 'delivered' } as { status: string; detail?: string },
}));

/** Work the session started, which holds a file until the test lets it end */
function pending(): Promise<never> {
  const resource = path.join(state.root, 'work');
  fs.writeFileSync(resource, 'owned by the session');
  return new Promise((_, reject) => {
    state.finish = () => {
      fs.rmSync(resource);
      reject(new DOMException('Stopped', 'AbortError'));
    };
  });
}

vi.mock('../../src/build/watch.ts', () => ({
  readWatchedInputs: () => ({ hashes: {}, savedAt: 0 }),
  backendRevision: () => 'built',
  runPackBuild: async (_root: string, _args: string[], { signal }: { signal: AbortSignal }) => {
    state.signal = signal;
    if (state.held === 'build') await pending();
  },
  startPackBuildWatcher: () => {
    const file = path.join(state.root, 'watcher');
    fs.writeFileSync(file, 'owned by the session');
    const done = new Promise<void>((_resolve, reject) => {
      state.fail = reject;
    });
    return { done, close: async () => fs.rmSync(file, { force: true }) };
  },
}));
vi.mock('../../src/build/fe-bundler.ts', () => ({
  findFEEntry: () => (state.held === 'server' ? path.join(state.root, 'fe.ts') : undefined),
  packDevServerInputs: () => 'inputs',
  packDevServerConfig: () => pending(),
}));
vi.mock('../../src/app/pack-host', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/app/pack-host.ts')>()),
  cliDirs: () => ({ data: path.join(state.root, 'data') }),
  resolvePackHost: () => ({ kind: 'source', root: state.root }),
  setHostHandoff: () => {},
}));
vi.mock('../../src/app/profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/app/profiles.ts')>()),
  profileFor: () => {
    const dir = path.join(state.root, 'profile');
    fs.mkdirSync(dir);
    return { name: 'cancel-test', dir, ephemeral: true };
  },
  removeProfile: (_dirs: unknown, directory: string) => fs.rmSync(directory, { recursive: true }),
}));
vi.mock('@apackdev/host/transport/tool-socket', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@apackdev/host/transport/tool-socket')>()),
  readApiRuntimeFile: () => ({ pid: process.pid }),
}));
vi.mock('@apackdev/host/dev-session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@apackdev/host/dev-session')>()),
  readSession: () => ({ startedBy: 'dev' }),
}));
vi.mock('../../src/app/drive-attach', () => ({ verifySessionHost: () => {} }));
vi.mock('../../src/app/app-api.ts', () => ({ installPackInApp: async () => state.install }));

import { dev } from '../../src/commands/dev.ts';

let terminate: () => void;
beforeEach(() => {
  state.root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-dev-cancellation-'));
  state.held = undefined;
  state.install = { status: 'delivered' };
  const manifest = JSON.stringify({ id: 'cancel-test', name: 'Cancel test', version: '1.0.0', features: {} });
  fs.writeFileSync(path.join(state.root, 'pack.ts'), "export default definePack({ id: 'cancel-test' });\n");
  fs.mkdirSync(path.join(state.root, 'dist'));
  fs.writeFileSync(path.join(state.root, 'dist/apack.json'), manifest);
  vi.spyOn(process, 'cwd').mockReturnValue(state.root);
  vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
  const on = process.on.bind(process);
  vi.spyOn(process, 'on').mockImplementation((event, listener) => {
    if (event === 'SIGTERM') {
      terminate = listener;
      return process;
    }
    if (event === 'SIGINT' || event === 'exit') return process;
    return on(event, listener);
  });
  vi.stubEnv('APACK_HOST', undefined);
  vi.stubEnv('APACK_HOST_EXECUTABLE', undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(state.root, { recursive: true, force: true });
});

it.each(['build', 'server'] as const)('lets its starting %s end before it removes its profile and exits', async (held) => {
  state.held = held;
  const stopped = expect(dev(['--fresh'])).rejects.toMatchObject({ name: 'AbortError' });
  const resource = path.join(state.root, 'work'),
    profile = path.join(state.root, 'profile');
  await settles(() => expect(fs.existsSync(resource)).toBe(true));
  terminate();
  await settles(() => expect(state.signal!.aborted).toBe(true));
  // A whole turn of the event loop, in which a session that didn't wait would have gone
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(process.exit).not.toHaveBeenCalled();
  expect(fs.existsSync(profile)).toBe(true);
  state.finish();
  await stopped;
  await settles(() => expect(process.exit).toHaveBeenCalledWith(0));
  expect(fs.existsSync(profile)).toBe(false);
});

it('closes a watcher that failed before it removes its profile', async () => {
  const failure = new Error('watch limit');
  const watching = expect(dev(['--fresh'])).rejects.toBe(failure);
  const resource = path.join(state.root, 'watcher');
  await settles(() => expect(fs.existsSync(resource)).toBe(true));
  state.fail(failure);
  await watching;
  expect(fs.existsSync(resource)).toBe(false);
  expect(fs.existsSync(path.join(state.root, 'profile'))).toBe(false);
});

it('keeps watching after the app refuses the first install, so the author can fix it and save', async () => {
  state.install = { status: 'failed', detail: '500 Internal Server Error: Failed to load pack cancel-test' };
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const failure = new Error('stop watching');
  const watching = expect(dev(['--fresh'])).rejects.toBe(failure);
  await settles(() => expect(fs.existsSync(path.join(state.root, 'watcher'))).toBe(true));
  expect(warn.mock.calls.flat().join(' ')).toContain('Failed to load pack cancel-test');
  state.fail(failure);
  await watching;
});
