// What the development loop does with a save: when it builds, what it delivers, what it asks for again, and how it ends.
//
// The pack is a real folder, so what a pass reads is what is on disk. Its events are the test's: `fs.watch` is replaced,
// and a build is a stand-in that writes the `dist` a build of those sources would.
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { PACK_LAYOUT } from '@apackdev/pack-format';
import type { AppDelivery } from '../../src/app/app-api.ts';
import { backendRevision, readWatchedInputs, startPackBuildWatcher, type WatchOptions } from '../../src/build/watch.ts';
import { SEALED, sealedPack, sealDist } from '../_support/sealed-pack.ts';

interface Watch {
  readonly directory: string;
  readonly receive: (event: string, name: string | null) => void;
  readonly watcher: EventEmitter & { close: ReturnType<typeof vi.fn> };
}

const { watches, reloadPack } = vi.hoisted(() => ({
  watches: [] as Watch[],
  reloadPack: vi.fn<() => Promise<AppDelivery>>(),
}));
vi.mock('node:fs', async (importOriginal) => {
  const { EventEmitter } = await import('node:events');
  return {
    ...(await importOriginal<typeof import('node:fs')>()),
    watch: vi.fn((directory: string, _options: unknown, receive: Watch['receive']) => {
      const watcher = Object.assign(new EventEmitter(), { close: vi.fn() });
      watches.push({ directory, receive, watcher });
      return watcher;
    }),
  };
});
vi.mock('../../src/app/app-api.ts', () => ({ reloadPack }));

const DEBOUNCE_MS = 300;
const SOURCE = 'src/main.ts';

let parent: string;
let root: string;
const build = vi.fn<NonNullable<WatchOptions['build']>>();

/** What the stand-in build makes of the pack: a backend that is its source, and a manifest */
const buildSources = async () => sealDist(root, backendOf(fs.readFileSync(path.join(root, SOURCE), 'utf8')));
const backendOf = (text: string) => ({ built: { [PACK_LAYOUT.runtimeEntry]: text } });

let saves = 0;
/** Writes a file as an editor would, at a time no save before it had */
function save(file: string, text: string): void {
  const absolute = path.join(root, file);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, text);
  const at = 4_000_000_000 + ++saves;
  fs.utimesSync(absolute, at, at);
}

/** The watches held now on `directory` (or on one file) */
const held = (directory: string) => watches.filter((entry) => entry.directory === directory && entry.watcher.close.mock.calls.length === 0);
/** What the system says about a file of the pack, to the watch on its folder */
function event(file: string): void {
  const [folder] = file.split('/');
  const inRoot = !file.includes('/');
  const watch = held(inRoot ? root : path.join(root, folder!));
  expect(watch, `a watch that sees ${file}`).toHaveLength(1);
  watch[0]!.receive('change', inRoot ? file : file.slice(folder!.length + 1));
}
/** Lets the passes asked for run */
const pass = () => vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
/** Whether another pass is asked for */
const passPending = () => vi.getTimerCount() > 0;

/**
 * Starts the watcher on the pack as it is, built and in the app, and past the pass its own first watches ask for. As on
 * Windows unless a case says otherwise, where the watches on folders are all there are
 */
async function start(options: Partial<WatchOptions> = {}) {
  const watcher = startPackBuildWatcher(root, {
    built: readWatchedInputs(root),
    delivered: backendRevision(root),
    platform: 'win32',
    build,
    ...options,
  });
  await pass();
  return watcher;
}

const said = (level: 'log' | 'warn' | 'error') => vi.mocked(console[level]).mock.calls.map(([line]) => String(line));

beforeEach(() => {
  vi.useFakeTimers();
  watches.length = 0;
  build.mockReset().mockImplementation(buildSources);
  reloadPack.mockReset().mockResolvedValue({ status: 'delivered' });
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  // As the disk spells it, which is how a linked package is watched: a temporary folder on Windows may come by a short name
  parent = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-watcher-')));
  root = sealedPack(path.join(parent, 'pack'), { files: { [SOURCE]: 'first' }, ...backendOf('first') });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  fs.rmSync(parent, { recursive: true, force: true });
});

describe('a save', () => {
  it('is built once and handed to the app, however many events it makes', async () => {
    const watcher = await start();
    save(SOURCE, 'second');
    event(SOURCE);
    event(SOURCE);
    await pass();
    event(SOURCE);
    await pass();
    expect(build).toHaveBeenCalledTimes(1);
    expect(reloadPack).toHaveBeenCalledTimes(1);
    expect(said('log')).toEqual([`[watch] ${SOURCE} — delivered to the app`]);

    // Saved again with what it holds, there is nothing to build either
    save(SOURCE, 'second');
    event(SOURCE);
    await pass();
    expect(build).toHaveBeenCalledTimes(1);
    await watcher.close();
  });

  it('that no build reads asks for nothing', async () => {
    const watcher = await start();
    for (const file of ['CLAUDE.md', '.apack', 'dist', 'node_modules', 'tests']) {
      event(file);
      expect(passPending(), file).toBe(false);
    }
    event('src/__generated__/events.ts');
    expect(passPending()).toBe(false);
    event(SOURCE);
    expect(passPending()).toBe(true);
    await watcher.close();
  });

  it('that lands while a build runs is built after it', async () => {
    const watcher = await start();
    build.mockImplementationOnce(async () => {
      await buildSources();
      save(SOURCE, 'third');
      event(SOURCE);
    });
    save(SOURCE, 'second');
    event(SOURCE);
    await pass();
    await pass();
    expect(build).toHaveBeenCalledTimes(2);
    expect(backendRevision(root)).toBe(await revisionOf('third'));
    await watcher.close();
  });

  it('is built whatever the file is called', async () => {
    const watcher = await start();
    // Assigning to this name on a plain object leaves no entry
    save('__proto__', 'added');
    event('__proto__');
    await pass();
    expect(build).toHaveBeenCalledTimes(1);
    await watcher.close();
  });

  it('nobody reported is found by the next pass, whatever asked for it', async () => {
    const watcher = await start();
    save(SOURCE, 'second');
    event('pack.ts');
    await pass();
    expect(said('log')).toEqual([`[watch] ${SOURCE} — delivered to the app`]);
    await watcher.close();
  });
});

/** The backend a build of `source` has */
async function revisionOf(source: string): Promise<string> {
  return backendRevision(sealedPack(path.join(parent, 'expected'), backendOf(source)));
}

describe('what the app is given', () => {
  it('is only a build whose backend changed, since a dev server serves it the frontend', async () => {
    const onBuilt = vi.fn(async () => {});
    const watcher = await start({ onBuilt });
    save('src/view.vue', '<template />');
    event('src/view.vue');
    await pass();
    expect(build).toHaveBeenCalledTimes(1);
    expect(onBuilt).toHaveBeenCalledTimes(1);
    expect(reloadPack).not.toHaveBeenCalled();
    expect(said('log')).toEqual(['[watch] src/view.vue — built; nothing to deliver']);
    await watcher.close();
  });

  it('goes through the session that knows how, when it has one', async () => {
    const deliver = vi.fn(async (): Promise<AppDelivery> => ({ status: 'delivered' }));
    const watcher = await start({ deliver });
    save(SOURCE, 'second');
    event(SOURCE);
    await pass();
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(reloadPack).not.toHaveBeenCalled();
    await watcher.close();
  });

  it('waits for no app that is not running: it takes the build when it starts', async () => {
    reloadPack.mockResolvedValue({ status: 'not-running', detail: 'no app' });
    const watcher = await start();
    save(SOURCE, 'second');
    event(SOURCE);
    await pass();
    save(SOURCE, 'second');
    event(SOURCE);
    await pass();
    expect(build).toHaveBeenCalledTimes(1);
    expect(reloadPack).toHaveBeenCalledTimes(1);
    await watcher.close();
  });
});

describe('what failed', () => {
  it.each(['the build', 'what follows it', 'the delivery', 'the app, refusing', 'the app, not answering'] as const)(
    'in %s is tried again at the next save, though the file holds the same, and not before',
    async (failing) => {
      const onBuilt = vi.fn(async () => {});
      if (failing === 'the build') build.mockRejectedValueOnce(new Error('it broke'));
      if (failing === 'what follows it') onBuilt.mockRejectedValueOnce(new Error('it broke'));
      if (failing === 'the delivery') reloadPack.mockRejectedValueOnce(new Error('it broke'));
      if (failing === 'the app, refusing') reloadPack.mockResolvedValueOnce({ status: 'failed', detail: 'it broke' });
      if (failing === 'the app, not answering') reloadPack.mockResolvedValueOnce({ status: 'unreachable', detail: 'it broke' });
      const watcher = await start({ onBuilt });
      save(SOURCE, 'second');
      event(SOURCE);
      await pass();
      expect(build).toHaveBeenCalledTimes(1);
      expect([...said('warn'), ...said('error')]).toEqual([expect.stringContaining('it broke')]);

      event(SOURCE);
      await pass();
      expect(passPending()).toBe(false);
      expect(build).toHaveBeenCalledTimes(1);

      save(SOURCE, 'second');
      event(SOURCE);
      await pass();
      expect(build).toHaveBeenCalledTimes(2);
      expect(said('log')).toEqual(['[watch] saved again — delivered to the app']);

      save(SOURCE, 'second');
      event(SOURCE);
      await pass();
      expect(build).toHaveBeenCalledTimes(2);
      await watcher.close();
    },
  );

  it('because the pack is another one now says to start again', async () => {
    const watcher = await start();
    build.mockImplementationOnce(async () => sealDist(root, { manifest: { ...SEALED, id: 'renamed' } }));
    save('pack.ts', '// renamed');
    event('pack.ts');
    await pass();
    expect(said('error')).toEqual([expect.stringContaining("the pack's id changed, so start the development session again")]);
    expect(reloadPack).not.toHaveBeenCalled();
    await watcher.close();
  });

  it('because the sources cannot be read is said, and passes once they can', async () => {
    const watcher = await start();
    const link = path.join(root, 'src/shared.ts');
    fs.symlinkSync(path.join(parent, 'nothing.ts'), link);
    event('src/shared.ts');
    await pass();
    expect(said('error')).toEqual([expect.stringContaining('Broken symbolic link in pack source: src/shared.ts')]);
    expect(build).not.toHaveBeenCalled();

    fs.rmSync(link);
    save('src/shared.ts', 'export {};');
    event('src/shared.ts');
    await pass();
    expect(build).toHaveBeenCalledTimes(1);
    await watcher.close();
  });

  it('because they became unreadable while a build ran is said though nothing reported it', async () => {
    const watcher = await start();
    build.mockImplementationOnce(async () => {
      await buildSources();
      fs.symlinkSync(path.join(parent, 'nothing.ts'), path.join(root, 'src/shared.ts'));
    });
    save(SOURCE, 'second');
    event(SOURCE);
    await pass();
    await pass();
    expect(said('error')).toEqual([expect.stringContaining('Broken symbolic link in pack source: src/shared.ts')]);
    expect(passPending()).toBe(false);
    await watcher.close();
  });
});

describe('the watches', () => {
  it('stay open while they are wanted, and a pass asks for another only when their set moved', async () => {
    const watcher = await start();
    const opened = watches.length;
    save(SOURCE, 'second');
    event(SOURCE);
    await pass();
    expect(passPending()).toBe(false);
    expect(watches).toHaveLength(opened);
    for (const entry of watches) expect(entry.watcher.close).not.toHaveBeenCalled();

    // A new folder has a watch of its own, and what the others lost when it opened is read for
    save('content/notes.md', '# Notes');
    event('content');
    await pass();
    expect(held(path.join(root, 'content'))).toHaveLength(1);
    expect(passPending()).toBe(true);
    await pass();
    expect(passPending()).toBe(false);
    expect(build).toHaveBeenCalledTimes(2);
    await watcher.close();
  });

  it('cover the packages the pack is built with', async () => {
    const linked = path.join(parent, 'linked');
    fs.mkdirSync(path.join(linked, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(linked, 'package.json'), '{}');
    fs.writeFileSync(path.join(linked, 'dist/index.js'), 'first');
    const modules = path.join(root, 'node_modules');
    fs.mkdirSync(path.join(modules, '@elmdb'), { recursive: true });
    fs.writeFileSync(path.join(modules, '.package-lock.json'), '{}');
    fs.symlinkSync(linked, path.join(modules, '@elmdb/ears'));
    const watcher = await start();

    fs.writeFileSync(path.join(linked, 'dist/index.js'), 'second');
    held(path.join(linked, 'dist'))[0]!.receive('change', 'index.js');
    await pass();
    expect(build).toHaveBeenCalledTimes(1);
    fs.writeFileSync(path.join(modules, '.package-lock.json'), '{ "installed": true }');
    held(modules)[0]!.receive('change', '.package-lock.json');
    await pass();
    expect(build).toHaveBeenCalledTimes(2);
    await watcher.close();
  });

  // The checkout may be on another drive of Windows than that package
  it('cover a package linked from outside the checkout the others come from', async () => {
    const linked = path.join(parent, 'linked');
    fs.mkdirSync(path.join(linked, 'dist'), { recursive: true });
    const modules = path.join(root, 'node_modules');
    for (const [name, directory] of [
      ['@elmdb/ears', linked],
      ['@apackdev/sdk', path.join(REPO_ROOT, 'packages/apack-sdk')],
    ] as const) {
      fs.mkdirSync(path.dirname(path.join(modules, name)), { recursive: true });
      fs.symlinkSync(directory, path.join(modules, name), 'dir');
    }
    const watcher = await start();
    expect(held(path.join(REPO_ROOT, 'packages/apack-sdk/src'))).toHaveLength(1);
    expect(held(path.join(linked, 'dist'))).toHaveLength(1);
    await watcher.close();
  });

  it('end the session when one fails, once the running build is drained, naming the folder', async () => {
    const watcher = await start();
    const stopped = Promise.withResolvers<AbortSignal>();
    const finish = Promise.withResolvers<void>();
    build.mockImplementationOnce(async (signal) => {
      signal.addEventListener('abort', () => stopped.resolve(signal), { once: true });
      await finish.promise;
      throw signal.reason;
    });
    save(SOURCE, 'second');
    event(SOURCE);
    await pass();

    let ended = false;
    const outcome = watcher.done.catch((error: unknown) => {
      ended = true;
      return error;
    });
    const failure = Object.assign(new Error('watch limit'), { code: 'EMFILE' });
    held(path.join(root, 'src'))[0]!.watcher.emit('error', failure);
    await stopped.promise;
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toBe(false);
    finish.resolve();
    expect(await outcome).toMatchObject({ message: `Cannot watch pack input "${path.join(root, 'src')}": watch limit`, cause: failure });
    expect(watches.filter((entry) => entry.watcher.close.mock.calls.length === 0)).toEqual([]);
    expect(said('error')).toEqual([]);
  });

  it('that cannot be opened at the start end it the same way', async () => {
    const failure = Object.assign(new Error('watch limit'), { code: 'EMFILE' });
    vi.mocked(fs.watch).mockImplementationOnce(() => {
      throw failure;
    });
    const watcher = await start();
    await expect(watcher.done).rejects.toMatchObject({ message: expect.stringContaining(`"${root}"`), cause: failure });
    expect(passPending()).toBe(false);
  });
});

describe('closing', () => {
  it('ends the running build first, and opens nothing after', async () => {
    const watcher = await start();
    const opened = watches.length;
    let ended = false;
    build.mockImplementationOnce(
      (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            save('extra/new.ts', 'export {};');
            ended = true;
            reject(signal.reason);
          });
        }),
    );
    save(SOURCE, 'second');
    event(SOURCE);
    await pass();
    await watcher.close();
    expect(ended).toBe(true);
    await expect(watcher.done).resolves.toBeUndefined();
    expect(watches).toHaveLength(opened);
    expect(said('error')).toEqual([]);

    watches.find((entry) => entry.directory === root)!.receive('change', SOURCE);
    expect(passPending()).toBe(false);
  });

  it('is what an ended session is from the start', async () => {
    const watcher = await start({ signal: AbortSignal.abort() });
    await expect(watcher.done).resolves.toBeUndefined();
    expect(watches).toEqual([]);
  });

  it('follows the session that ends', async () => {
    const session = new AbortController();
    const watcher = await start({ signal: session.signal });
    session.abort();
    await expect(watcher.done).resolves.toBeUndefined();
    expect(watches.filter((entry) => entry.watcher.close.mock.calls.length === 0)).toEqual([]);
  });
});

describe('the watches for each file it knows, which macOS and Linux need', () => {
  /** A new watch reads its file once the system has armed it, which is real work that fake timers don't move */
  const armed = async () => {
    await new Promise((resolve) => fs.stat(root, resolve));
    await new Promise((resolve) => fs.stat(root, resolve));
  };

  it.each([
    { platform: 'darwin', on: 'the file', watched: ['pack.ts', 'package.json', SOURCE] },
    { platform: 'linux', on: 'its folder', watched: ['', 'src'] },
    { platform: 'win32', on: 'nothing', watched: [] },
  ] as const)('are on $on on $platform', async ({ platform, watched }) => {
    const watcher = await start({ platform, directoryWatches: false });
    await armed();
    expect(watches.map((entry) => entry.directory).sort()).toEqual(watched.map((file) => path.join(root, file)));
    await watcher.close();
  });

  it.each([
    { platform: 'darwin', on: SOURCE },
    { platform: 'linux', on: 'src' },
  ] as const)('bring a save by themselves on $platform', async ({ platform, on }) => {
    const watcher = await start({ platform, directoryWatches: false });
    await armed();
    save(SOURCE, 'second');
    held(path.join(root, on))[0]!.receive('change', path.basename(SOURCE));
    await pass();
    expect(build).toHaveBeenCalledTimes(1);
    await watcher.close();
  });

  it('are opened on a new file by the pass that finds it, which asks for no other', async () => {
    const watcher = await start({ platform: 'darwin' });
    await armed();
    save('src/added.ts', 'export {};');
    event('src/added.ts');
    await pass();
    await armed();
    expect(held(path.join(root, 'src/added.ts'))).toHaveLength(1);
    expect(passPending()).toBe(false);
    expect(build).toHaveBeenCalledTimes(1);
    await watcher.close();
  });
});
